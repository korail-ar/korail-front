"""Exercise the private collection API with synthetic frames in an isolated test store."""

import argparse
import base64
import io
import json
import secrets
import time
import urllib.error
import urllib.request
from http.cookiejar import CookieJar

from PIL import Image, ImageDraw


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--base-url', default='http://127.0.0.1:3005')
    parser.add_argument('--password', required=True)
    parser.add_argument('--verify-id', help='Check an existing collected record after server restart')
    args = parser.parse_args()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()))

    if args.verify_id:
        req = urllib.request.Request(args.base_url + '/api/admin/recognition/login',
                                     data=json.dumps({'password': args.password}).encode('utf-8'),
                                     headers={'Origin': args.base_url, 'Content-Type': 'application/json'}, method='POST')
        with opener.open(req, timeout=15) as response:
            assert json.load(response)['ok']
        with opener.open(args.base_url + '/api/admin/recognition', timeout=15) as response:
            records = json.load(response)['records']
        record = next(item for item in records if item['id'] == args.verify_id)
        with opener.open(args.base_url + f'/api/admin/recognition/{args.verify_id}/image', timeout=15) as response:
            image_bytes = len(response.read())
        with opener.open(args.base_url + '/admin/recognition', timeout=15) as response:
            page = response.read().decode('utf-8')
        assert args.verify_id in page
        print(json.dumps({'id': args.verify_id, 'engine': record['engine'], 'status': record['status'],
                          'imageBytes': image_bytes, 'visibleInAdminPage': True}, ensure_ascii=False))
        return

    image = Image.new('RGB', (96, 96), '#b03a30')
    draw = ImageDraw.Draw(image)
    offset = secrets.randbelow(40)
    draw.rectangle((10 + offset, 25, 45 + offset, 60), fill='#253a80')
    output = io.BytesIO()
    image.save(output, format='JPEG', quality=75)
    encoded = base64.b64encode(output.getvalue()).decode('ascii')

    def request(path, method='GET', payload=None):
        data = json.dumps(payload).encode('utf-8') if payload is not None else None
        headers = {'Origin': args.base_url, 'Content-Type': 'application/json'} if data else {}
        req = urllib.request.Request(args.base_url + path, data=data, headers=headers, method=method)
        return opener.open(req, timeout=15)

    def collect(engine, status):
        started = time.perf_counter()
        with request('/api/recognition-collection', 'POST', {
            'consent': True, 'image': encoded, 'engine': engine, 'status': 'FAILURE',
            'candidateIds': [], 'text': '', 'confidence': None, 'fields': [],
            'error': 'synthetic smoke check', 'orbStatus': status,
        }) as response:
            result = json.load(response)
        return result, round((time.perf_counter() - started) * 1000, 1)

    ocr, ocr_ms = collect('OCR', None)
    orb, orb_ms = collect('ORB', 'NO_FEATURES')
    assert ocr['imageStored'] is True
    assert orb['imageStored'] is False

    try:
        request(f"/api/admin/recognition/{ocr['id']}/image")
        raise AssertionError('unauthenticated image access succeeded')
    except urllib.error.HTTPError as error:
        assert error.code == 401

    with request('/api/admin/recognition/login', 'POST', {'password': args.password}) as response:
        assert json.load(response)['ok']
    with request('/api/admin/recognition') as response:
        records = json.load(response)['records']
    by_id = {record['id']: record for record in records}
    assert by_id[ocr['id']]['engine'] == 'OCR'
    assert by_id[orb['id']]['engine'] == 'ORB'
    assert by_id[orb['id']]['duplicateOf'] == ocr['id']
    assert by_id[orb['id']]['imageRefId'] == ocr['id']
    with request(f"/api/admin/recognition/{ocr['id']}/image") as response:
        ocr_image = response.read()
    with request(f"/api/admin/recognition/{orb['id']}/image") as response:
        assert response.read() == ocr_image
    with request(f"/api/admin/recognition/{ocr['id']}", 'PATCH', {
        'facilityId': 26, 'reviewStatus': 'APPROVED',
    }) as response:
        assert json.load(response)['record']['facilityId'] == 26
    with request('/admin/recognition') as response:
        assert response.status == 200
    print(json.dumps({'ocrId': ocr['id'], 'orbId': orb['id'], 'ocrCollectionMs': ocr_ms,
                      'orbCollectionMs': orb_ms, 'sharedImageBytes': len(ocr_image)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
