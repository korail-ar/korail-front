"""Evaluate unseen alternate frames against one primary frame per capture group.

This measures image identity, not physical-location accuracy. Independent field
captures and verified graph labels are required for the latter.
"""

import argparse
import json
import statistics
import time
import zipfile
from pathlib import Path

import cv2
import numpy as np

from importlib.machinery import SourceFileLoader

builder = SourceFileLoader('landmark_builder', str(Path(__file__).with_name('build-landmark-index.py'))).load_module()


def extract(archive, name, orb):
    _, gray = builder.prepared_image(archive.read(name))
    return orb.detectAndCompute(gray, None)


def score(query, reference, matcher):
    query_points, query_descriptors = query
    reference_points, reference_descriptors = reference
    if query_descriptors is None or reference_descriptors is None:
        return 0
    pairs = matcher.knnMatch(query_descriptors, reference_descriptors, k=2)
    good = [first for first, second in pairs if first.distance < 0.72 * second.distance]
    if len(good) < 12:
        return 0
    source = np.float32([query_points[match.queryIdx].pt for match in good])
    target = np.float32([reference_points[match.trainIdx].pt for match in good])
    _, mask = cv2.findHomography(source, target, cv2.RANSAC, 4)
    return int(mask.sum()) if mask is not None else 0


def percentile(values, percent):
    ordered = sorted(values)
    return round(ordered[min(len(ordered) - 1, int((len(ordered) - 1) * percent))], 1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--selected', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    orb = cv2.ORB_create(nfeatures=600)
    matcher = cv2.BFMatcher(cv2.NORM_HAMMING)
    with zipfile.ZipFile(args.selected) as archive:
        names = [name for name in archive.namelist() if name.endswith('.jpg') and '/' in name]
        primary = {name.split('/')[1]: name for name in names if name.startswith('primary/')}
        alternate = [(name.split('/')[1], name) for name in names if name.startswith('alternate/')
                     and name.split('/')[1] in primary]
        load_start = time.perf_counter()
        gallery = {group: extract(archive, name, orb) for group, name in primary.items()}
        load_ms = (time.perf_counter() - load_start) * 1000
        latencies = []
        correct = 0
        confirmed = 0
        false_confirmed = 0
        for expected, name in alternate:
            started = time.perf_counter()
            query = extract(archive, name, orb)
            scores = sorted(((score(query, reference, matcher), group)
                             for group, reference in gallery.items()), reverse=True)
            latencies.append((time.perf_counter() - started) * 1000)
            predicted = scores[0][1]
            correct += predicted == expected
            strong = scores[0][0] >= 12 and scores[0][0] >= 1.25 * max(1, scores[1][0])
            confirmed += strong
            false_confirmed += strong and predicted != expected
    report = {
        'evaluation': 'alternate frames excluded from the 31-image gallery',
        'galleryImages': len(gallery), 'testFrames': len(alternate),
        'firstRecognitionMsIncludingGalleryLoad': round(load_ms + latencies[0], 1),
        'averageMs': round(statistics.mean(latencies), 1),
        'p50Ms': percentile(latencies, 0.50), 'p95Ms': percentile(latencies, 0.95),
        'maxMs': round(max(latencies), 1),
        'captureGroupTop1Accuracy': round(correct / len(alternate), 4),
        'highConfidenceCount': confirmed,
        'falseHighConfidenceCount': false_confirmed,
        'falseHighConfidenceRate': round(false_confirmed / max(confirmed, 1), 4),
        'ocrApiCallsHybridWithUnverifiedLocations': len(alternate),
        'ocrApiCallsOcrOnly': len(alternate),
        'locationAccuracy': None,
        'note': 'All 106 photos remain unverified for physical floor/node mapping. Browser timing requires device testing.',
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
