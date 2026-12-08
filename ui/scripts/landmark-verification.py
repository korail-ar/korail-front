"""Make a review sheet and CSV without guessing physical landmark positions."""

import argparse
import csv
import io
import json
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--selected', type=Path, required=True)
    parser.add_argument('--index', type=Path, required=True)
    parser.add_argument('--ocr-cache', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    images = json.loads(args.index.read_text(encoding='utf-8'))['images']
    ocr = json.loads(args.ocr_cache.read_text(encoding='utf-8'))
    with (args.output / 'landmark-verification.csv').open('w', encoding='utf-8-sig', newline='') as handle:
        writer = csv.writer(handle)
        writer.writerow(['sha256', 'captureGroup', 'sourceFile', 'ocrText',
                         'physicalLandmarkName', 'floor', 'nodeId', 'verificationStatus'])
        for item in images:
            writer.writerow([item['sha256'], item['captureGroup'], item['files'][0],
                             ocr.get(item['sha256'], {}).get('text', '')[:200], '', '', '', 'UNVERIFIED'])
    columns = 8
    tile_width, tile_height = 180, 160
    sheet = Image.new('RGB', (columns * tile_width, ((len(images) + columns - 1) // columns) * tile_height), 'white')
    draw = ImageDraw.Draw(sheet)
    with zipfile.ZipFile(args.selected) as archive:
        for index, item in enumerate(images):
            image = Image.open(io.BytesIO(archive.read(item['files'][0]))).convert('RGB')
            thumb = ImageOps.contain(image, (tile_width - 8, 125))
            x = (index % columns) * tile_width
            y = (index // columns) * tile_height
            sheet.paste(thumb, (x + (tile_width - thumb.width) // 2, y))
            draw.text((x + 4, y + 128), f'{index + 1:03d} {item["sha256"][:10]}', fill='black')
            draw.text((x + 4, y + 144), (item['captureGroup'] or '')[-17:], fill='black')
    sheet.save(args.output / 'landmark-contact-sheet.jpg', quality=85)
    print(f'{len(images)} images prepared for manual verification')


if __name__ == '__main__':
    main()
