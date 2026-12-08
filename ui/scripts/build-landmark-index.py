"""Build a hash-deduplicated OCR/ORB landmark index from the two field ZIPs.

The mapping file is keyed by image SHA-256. Unknown floor/node/landmark values stay
UNVERIFIED; an OCR sign destination is never used as the camera's location.
"""

import argparse
import base64
import hashlib
import json
import struct
import time
import urllib.error
import urllib.request
import zipfile
from collections import defaultdict
from pathlib import Path

import cv2
import numpy as np


IMAGE_SUFFIXES = {'.jpg', '.jpeg', '.png', '.webp'}


def images_in_zip(path: Path):
    images = {}
    with zipfile.ZipFile(path) as archive:
        for member in archive.infolist():
            if (member.is_dir() or Path(member.filename).suffix.lower() not in IMAGE_SUFFIXES
                    or Path(member.filename).name.endswith('_preview.jpg')):
                continue
            if member.file_size > 25 * 1024 * 1024:
                raise ValueError(f'Image exceeds 25 MB: {member.filename}')
            data = archive.read(member)
            digest = hashlib.sha256(data).hexdigest()
            images.setdefault(digest, {'bytes': data, 'names': []})['names'].append(member.filename)
    return images


def prepared_image(data: bytes):
    image = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError('Unsupported or damaged image')
    height, width = image.shape[:2]
    scale = min(1, 960 / max(width, height))
    if scale < 1:
        image = cv2.resize(image, (round(width * scale), round(height * scale)),
                           interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    gray = cv2.createCLAHE(clipLimit=2, tileGridSize=(8, 8)).apply(gray)
    return image, gray


def ocr_image(endpoint: str, image, attempts=3):
    ok, encoded = cv2.imencode('.jpg', image, [cv2.IMWRITE_JPEG_QUALITY, 70])
    if not ok:
        raise ValueError('JPEG encoding failed')
    body = json.dumps({'image': base64.b64encode(encoded).decode('ascii'),
                       'format': 'jpg'}).encode('utf-8')
    request = urllib.request.Request(endpoint, data=body, method='POST',
                                     headers={'Content-Type': 'application/json'})
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(request, timeout=25) as response:
                result = json.load(response)
            if not result.get('ok'):
                raise RuntimeError(result.get('message', 'OCR returned no result'))
            return {
                'text': result.get('text', ''),
                'normalized': normalize_text(result.get('text', '')),
                'confidence': result.get('confidence'),
                'fields': result.get('fields', []),
            }
        except urllib.error.HTTPError as error:
            if error.code != 429 or attempt == attempts - 1:
                raise
            retry = json.load(error).get('retryAfterSec', 60)
            time.sleep(min(max(int(retry), 1), 90))
    raise RuntimeError('OCR retries exhausted')


def normalize_text(value: str):
    import re
    import unicodedata
    return re.sub(r'[^0-9a-z\uac00-\ud7a3]', '', unicodedata.normalize('NFKC', value).lower())


def build(selected_zip: Path, priority_zip: Path, output: Path, mapping_path: Path | None,
          endpoint: str | None):
    selected = images_in_zip(selected_zip)
    priority = images_in_zip(priority_zip)
    missing = sorted(set(priority) - set(selected))
    if missing:
        raise ValueError(f'OCR priority ZIP has {len(missing)} images outside selected ZIP')
    mapping = json.loads(mapping_path.read_text(encoding='utf-8')) if mapping_path else {}
    data_root = Path(__file__).resolve().parent.parent / 'src' / 'data'
    places = {f'facility:{place["id"]}': place for place in
              json.loads((data_root / 'station' / 'station3f.generated.json').read_text(encoding='utf-8'))['places']}
    graph = json.loads((data_root / 'navigation' / 'graph.generated.json').read_text(encoding='utf-8'))
    graph_nodes = {floor: {node['id'] for node in details['nodes']}
                   for floor, details in graph['floors'].items()}
    output.mkdir(parents=True, exist_ok=True)
    cache_file = output / 'ocr-cache.json'
    cache = json.loads(cache_file.read_text(encoding='utf-8')) if cache_file.exists() else {}
    cache = {digest: value for digest, value in cache.items() if digest in priority}
    for value in cache.values():
        value['normalized'] = normalize_text(value.get('text', ''))
    cache_file.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding='utf-8')
    orb = cv2.ORB_create(nfeatures=600)
    index = []
    unverified = []
    groups = defaultdict(list)
    capture_groups = defaultdict(list)
    landmarks = []
    binary_file = output / 'orb-index.bin'
    with binary_file.open('wb') as binary:
        for digest, item in sorted(selected.items()):
            image, gray = prepared_image(item['bytes'])
            keypoints, descriptors = orb.detectAndCompute(gray, None)
            offset = binary.tell()
            count = 0 if descriptors is None else len(descriptors)
            if descriptors is not None:
                for keypoint, descriptor in zip(keypoints, descriptors):
                    x = max(0, min(65535, round(keypoint.pt[0])))
                    y = max(0, min(65535, round(keypoint.pt[1])))
                    binary.write(struct.pack('<HH', x, y))
                    binary.write(descriptor.tobytes())
            record = mapping.get(digest, {})
            capture_group = next((name.split('/')[1] for name in item['names']
                                  if name.startswith('primary/') or name.startswith('alternate/')), None)
            landmark_id = record.get('landmarkId')
            floor = record.get('floor')
            node_id = record.get('nodeId')
            verified = bool(landmark_id and floor and node_id
                            and record.get('verificationStatus') == 'VERIFIED')
            if verified:
                place = places.get(landmark_id)
                if (place is None or place['floor'] != floor or place.get('routeNodeId') != node_id
                        or node_id not in graph_nodes.get(floor, set())):
                    raise ValueError(f'Invalid verified facility/floor/graph node for {digest}')
            else:
                place = None
            if not verified:
                unverified.append({'sha256': digest, 'files': item['names'],
                                   'reason': 'Confirm physical landmark, floor, and graph node'})
            if digest in priority and digest not in cache and endpoint:
                cache[digest] = ocr_image(endpoint, image)
                cache_file.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding='utf-8')
                print(f'OCR cached {len(set(cache) & set(priority))}/{len(priority)}', flush=True)
            index.append({
                'sha256': digest, 'files': item['names'], 'landmarkId': landmark_id,
                'floor': floor, 'nodeId': node_id,
                'verificationStatus': 'VERIFIED' if verified else 'UNVERIFIED',
                'ocrPriority': digest in priority,
                'captureGroup': capture_group,
                'width': int(gray.shape[1]), 'height': int(gray.shape[0]),
                'offset': offset, 'count': count,
            })
            landmarks.append({
                'landmarkId': landmark_id,
                'name': record.get('name') or (place['name'] if place else None),
                'aliases': record.get('aliases', place.get('aliases', []) if place else []),
                'floor': floor,
                'nodeId': node_id,
                'referenceImages': [digest],
                'captureGroup': capture_group,
                'ocrTexts': [cache[digest]] if digest in cache else [],
                'descriptors': {'offset': offset, 'count': count},
                'verificationStatus': 'VERIFIED' if verified else 'UNVERIFIED',
                'signDestinationCandidates': [],
            })
            if landmark_id:
                groups[landmark_id].append(digest)
            if capture_group:
                capture_groups[capture_group].append(digest)
    version = hashlib.sha256(''.join(sorted(selected)).encode('ascii')).hexdigest()[:16]
    (output / 'orb-index.json').write_text(json.dumps({
        'schemaVersion': 1, 'format': 'little-endian [uint16 x, uint16 y, uint8 descriptor[32]]',
        'recordBytes': 36, 'images': index,
        'groups': dict(groups), 'captureGroups': dict(capture_groups),
        'priorityCount': len(priority), 'version': version,
    }, ensure_ascii=False, indent=2), encoding='utf-8')
    (output / 'landmarks.json').write_text(
        json.dumps({'schemaVersion': 1, 'landmarks': landmarks}, ensure_ascii=False, indent=2),
        encoding='utf-8')
    (output / 'unverified-landmarks.json').write_text(
        json.dumps(unverified, ensure_ascii=False, indent=2), encoding='utf-8')
    if not cache_file.exists():
        cache_file.write_text('{}\n', encoding='utf-8')
    return {'images': len(index), 'ocrPriority': len(priority),
            'ocrCached': len(set(cache) & set(priority)), 'unverified': len(unverified),
            'descriptorBytes': binary_file.stat().st_size}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--selected', type=Path, required=True)
    parser.add_argument('--priority', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--mapping', type=Path)
    parser.add_argument('--ocr-endpoint', help='Existing server-side CLOVA proxy URL')
    args = parser.parse_args()
    print(json.dumps(build(args.selected, args.priority, args.output, args.mapping,
                           args.ocr_endpoint), ensure_ascii=False))


if __name__ == '__main__':
    main()
