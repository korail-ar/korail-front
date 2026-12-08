# Daejeon station landmark recognition: initial evaluation

## Input and artifacts

- `daejeon_selected_frames.zip`: 106 reference frames after excluding three preview JPGs.
- `daejeon_ocr_priority.zip`: 42 priority frames, all present in the 106-frame set.
- `public/landmarks/orb-index.bin`: 2,289,600 bytes of ORB keypoints/descriptors.
- `public/landmarks/ocr-cache.json`: 42 CLOVA results keyed by SHA-256, with text, confidence, and word polygons.
- All 106 physical landmark mappings remain `UNVERIFIED`. No floor or graph node was inferred from destination text on signs.
- Published recognition assets total 16,464,299 bytes before transfer compression. The browser fetches 15,969,693 bytes of these (OpenCV.js, binary index, index JSON, OCR cache) on its first session; IndexedDB caches the binary index by version.

## Measured image matching

An offline leave-alternate-frame-out check used 30 primary frames as the gallery and 76 different frames from the same capture groups as queries. The full deployed index still contains all 106 frames. Measurements below use Python/OpenCV on this PC; they are not mobile browser timings.

| Metric | Result |
| --- | ---: |
| First recognition including gallery preparation | 569.8 ms |
| Mean / P50 / P95 / maximum query time | 23.5 / 23.0 / 27.4 / 30.9 ms |
| Capture-group top-1 accuracy | 64/76 (84.2%) |
| High-confidence capture-group results | 62/76 |
| Wrong high-confidence capture-group results | 0/62 |

The JavaScript worker matched one indexed photo with 235 RANSAC inliers in 584 ms on this PC. That result remained `NEEDS_OCR` because its physical position is unverified.

## OCR-only comparison and limits

An OCR-only flow would call CLOVA for each of the 76 test frames. With every physical mapping unverified, the hybrid flow must also fall back to OCR for position decisions, so its current API-call saving is **zero**. OCR request latency and landmark-location accuracy were not measured on the 76 frames. It would be misleading to claim a 1-second end-to-end location fix from the image-group timings.

No independent field video, ground-truth floor/node labels, iOS Safari results, Android Chrome results, browser memory profile, or frame-drop trace was supplied. Those measures remain open. The worker uses latest-frame-only scheduling and a 12-second OCR cooldown, but device latency and drop rate need field measurement.

## Reproduce

From the repository worktree root, with Python `opencv-python`, `numpy`, and `Pillow` installed:

```powershell
python ui/scripts/build-landmark-index.py --selected ../../daejeon_selected_frames.zip --priority ../../daejeon_ocr_priority.zip --output ui/public/landmarks
python ui/scripts/benchmark-landmarks.py --selected ../../daejeon_selected_frames.zip --output ui/docs/landmarks/landmark-benchmark.json
python ui/scripts/landmark-verification.py --selected ../../daejeon_selected_frames.zip --index ui/public/landmarks/orb-index.json --ocr-cache ui/public/landmarks/ocr-cache.json --output ui/docs/landmarks
```

The first OCR precomputation also used `--ocr-endpoint https://korail-git-dev-onz-project.vercel.app/api/ocr/clova`. Subsequent runs reuse the SHA-256 cache and do not call CLOVA for cached frames. To verify physical mappings, fill `landmark-verification.csv`, review the contact sheet, and supply a JSON mapping keyed by SHA-256 to `--mapping`. A `VERIFIED` mapping must match a canonical facility, floor, route node, and graph node or the build fails.

From `ui/`, run `npm run build`, `npm run typecheck`, `npm run lint`, and `vitest run` using Node 24. The current system Node 22.11 cannot load a test dependency. Test the camera on target phones before using a 1-second target as an achieved metric.
