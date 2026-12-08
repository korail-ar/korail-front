/* Browser-only ORB recognition. An unverified photo can never confirm a position. */
/* eslint-disable no-restricted-syntax */
/* global cv, importScripts */
let engine;
let catalog;
let binary;
let ready = false;

function openCache() {
  return new Promise((resolve) => {
    if (!globalThis.indexedDB) { resolve(null); return; }
    const request = indexedDB.open('daejeon-landmark-index', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('assets');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

async function cachedBinary(version) {
  const database = await openCache();
  if (!database) return fetch('/landmarks/orb-index.bin').then((response) => response.arrayBuffer());
  const stored = await new Promise((resolve) => {
    const request = database.transaction('assets').objectStore('assets').get(version);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
  if (stored) { database.close(); return stored; }
  const downloaded = await fetch('/landmarks/orb-index.bin').then((response) => response.arrayBuffer());
  const transaction = database.transaction('assets', 'readwrite');
  transaction.objectStore('assets').clear();
  transaction.objectStore('assets').put(downloaded, version);
  transaction.oncomplete = () => database.close();
  return downloaded;
}

async function initialize() {
  importScripts('/vendor/opencv.js');
  engine = await Promise.resolve(cv);
  const metadata = await fetch('/landmarks/orb-index.json').then((response) => response.json());
  const descriptors = await cachedBinary(metadata.version);
  catalog = metadata.images;
  binary = new DataView(descriptors);
  ready = true;
  postMessage({ type: 'ready', images: catalog.length, bytes: descriptors.byteLength });
}

function referenceDescriptors(image) {
  const mat = new engine.Mat(image.count, 32, engine.CV_8UC1);
  for (let row = 0; row < image.count; row += 1) {
    const offset = image.offset + row * 36 + 4;
    mat.data.set(new Uint8Array(binary.buffer, offset, 32), row * 32);
  }
  return mat;
}

function verifyGeometry(queryPoints, queryDescriptors, image) {
  if (image.count < 12) return null;
  const reference = referenceDescriptors(image);
  const matcher = new engine.BFMatcher(engine.NORM_HAMMING, false);
  const pairs = new engine.DMatchVectorVector();
  const source = [];
  const target = [];
  try {
    matcher.knnMatch(queryDescriptors, reference, pairs, 2);
    for (let row = 0; row < pairs.size(); row += 1) {
      const pair = pairs.get(row);
      if (pair.size() >= 2) {
        const best = pair.get(0);
        const second = pair.get(1);
        if (best.distance < 0.72 * second.distance) {
          const point = queryPoints.get(best.queryIdx).pt;
          const offset = image.offset + best.trainIdx * 36;
          source.push(point.x, point.y);
          target.push(binary.getUint16(offset, true), binary.getUint16(offset + 2, true));
        }
      }
      pair.delete();
    }
    if (source.length < 24) return null;
    const from = engine.matFromArray(source.length / 2, 1, engine.CV_32FC2, source);
    const to = engine.matFromArray(target.length / 2, 1, engine.CV_32FC2, target);
    const mask = new engine.Mat();
    const transform = engine.findHomography(from, to, engine.RANSAC, 4, mask);
    const inliers = mask.empty() ? 0 : Array.from(mask.data).filter(Boolean).length;
    transform.delete(); mask.delete(); from.delete(); to.delete();
    if (inliers < 12 || inliers / (source.length / 2) < 0.45) return null;
    return { sha256: image.sha256, landmarkId: image.landmarkId,
      floor: image.floor, nodeId: image.nodeId,
      verificationStatus: image.verificationStatus,
      matches: source.length / 2, inliers,
      confidence: Math.min(1, inliers / 30) * (inliers / (source.length / 2)) };
  } finally {
    pairs.delete(); matcher.delete(); reference.delete();
  }
}

function recognize({ pixels, width, height, floor, nearbyNodeIds, id }) {
  const started = performance.now();
  const rgba = new engine.Mat(height, width, engine.CV_8UC4);
  rgba.data.set(new Uint8Array(pixels));
  const gray = new engine.Mat();
  const enhanced = new engine.Mat();
  const edges = new engine.Mat();
  const mean = new engine.Mat();
  const standardDeviation = new engine.Mat();
  const emptyMask = new engine.Mat();
  const clahe = new engine.CLAHE(2, new engine.Size(8, 8));
  const orb = new engine.ORB(600);
  const keypoints = new engine.KeyPointVector();
  const descriptors = new engine.Mat();
  try {
    engine.cvtColor(rgba, gray, engine.COLOR_RGBA2GRAY);
    engine.Laplacian(gray, edges, engine.CV_16S);
    engine.meanStdDev(edges, mean, standardDeviation);
    const sharpness = standardDeviation.doubleAt(0, 0) ** 2;
    if (sharpness < 50) return { id, status: 'BLURRY', elapsedMs: performance.now() - started };
    clahe.apply(gray, enhanced);
    orb.detectAndCompute(enhanced, emptyMask, keypoints, descriptors);
    if (descriptors.rows < 20) return { id, status: 'NO_FEATURES', elapsedMs: performance.now() - started };
    const nearby = new Set(nearbyNodeIds || []);
    let candidates = catalog.filter((item) => item.count >= 12 && (!floor || item.floor === floor));
    if (!candidates.length) candidates = catalog.filter((item) => item.count >= 12);
    candidates.sort((a, b) => Number(nearby.has(b.nodeId)) - Number(nearby.has(a.nodeId)));
    const results = [];
    for (const image of candidates) {
      const result = verifyGeometry(keypoints, descriptors, image);
      if (result) results.push(result);
      if (performance.now() - started > 700) break;
    }
    if (!results.length && floor) {
      for (const image of catalog.filter((item) => item.count >= 12 && item.floor !== floor)) {
        const result = verifyGeometry(keypoints, descriptors, image);
        if (result) results.push(result);
        if (performance.now() - started > 850) break;
      }
    }
    results.sort((a, b) => b.confidence - a.confidence);
    const first = results[0];
    const second = results.find((item) => item.landmarkId !== first?.landmarkId);
    const confirmed = first?.verificationStatus === 'VERIFIED' && first.confidence >= 0.5
      && (!second || first.confidence > second.confidence * 1.25);
    return { id, status: confirmed ? 'MATCH' : 'NEEDS_OCR', candidates: results.slice(0, 3),
      elapsedMs: performance.now() - started };
  } finally {
    descriptors.delete(); keypoints.delete(); orb.delete(); clahe.delete();
    emptyMask.delete(); standardDeviation.delete(); mean.delete();
    edges.delete(); enhanced.delete(); gray.delete(); rgba.delete();
  }
}

onmessage = async ({ data }) => {
  try {
    if (data.type === 'init' && !ready) await initialize();
    if (data.type === 'recognize' && ready) postMessage({ type: 'result', ...recognize(data) });
  } catch (error) {
    postMessage({ type: 'error', id: data.id, message: String(error) });
  }
};
