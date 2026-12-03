'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { FLOOR_LABELS, STATION } from '@/lib/station/data';
import matchOcrStart from '@/lib/station/ocrStart';
import { matchOcrReference, type OcrReference } from '@/lib/station/ocrReference';
import type { FloorId } from '@/lib/station/types';

interface CameraStartProps {
  onSelect: (id: string) => void;
}

export default function CameraStart({ onSelect }: CameraStartProps) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const worker = useRef<Worker | null>(null);
  const workerBusy = useRef(false);
  const lastImage = useRef('');
  const lastOcr = useRef(0);
  const ocrBusy = useRef(false);
  const ocrReferences = useRef<Record<string, OcrReference>>({});
  const [workerReady, setWorkerReady] = useState(false);
  const [imageMatch, setImageMatch] = useState<{ landmarkId: string; nodeId: string; sha256: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [floor, setFloor] = useState<FloorId | ''>('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const match = useMemo(() => matchOcrStart(text, floor || undefined), [text, floor]);
  const floorRef = useRef(floor);
  useEffect(() => { floorRef.current = floor; }, [floor]);

  useEffect(() => {
    const imageWorker = new Worker('/landmark-worker.js');
    worker.current = imageWorker;
    imageWorker.onmessage = ({ data }) => {
      if (data.type === 'ready') { setWorkerReady(true); return; }
      workerBusy.current = false;
      if (data.type === 'error') { setWorkerReady(false); return; }
      const candidate = data.candidates?.[0];
      if (data.status === 'MATCH' && candidate?.verificationStatus === 'VERIFIED' &&
          STATION.places.some((place) => candidate.landmarkId === `facility:${place.id}` &&
            candidate.nodeId === place.routeNodeId)) {
        if (lastImage.current !== candidate.sha256) {
          lastImage.current = candidate.sha256;
          setImageMatch(candidate);
          setMessage('사진으로 시설을 찾았어요. 출발 위치를 확인해 주세요.');
        }
      } else if (data.status !== 'BLURRY' && Date.now() - lastOcr.current > 12_000) {
        setImageMatch(null);
        lastOcr.current = Date.now();
        document.getElementById('camera-start-ocr')?.click();
      }
    };
    imageWorker.postMessage({ type: 'init' });
    return () => { imageWorker.terminate(); worker.current = null; };
  }, []);

  useEffect(() => {
    if (!open || !workerReady) return undefined;
    const timer = window.setInterval(() => {
      const source = video.current;
      if (!source?.videoWidth || workerBusy.current || ocrBusy.current) return;
      const scale = Math.min(1, 640 / Math.max(source.videoWidth, source.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(source.videoWidth * scale);
      canvas.height = Math.round(source.videoHeight * scale);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return;
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data.buffer;
      workerBusy.current = true;
      worker.current?.postMessage({ type: 'recognize', pixels, width: canvas.width,
        height: canvas.height, floor: floorRef.current || null }, [pixels]);
    }, 650);
    return () => window.clearInterval(timer);
  }, [open, workerReady]);

  useEffect(() => {
    fetch('/landmarks/ocr-cache.json').then((response) => response.json())
      .then((references: Record<string, OcrReference>) => { ocrReferences.current = references; })
      .catch(() => {});
    fetch('/api/ocr/clova', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data: { clova?: { configured?: boolean } }) => setConfigured(Boolean(data.clova?.configured)))
      .catch(() => setConfigured(false));
    return () => stream.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const stop = () => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    lastImage.current = '';
    setImageMatch(null);
    setOpen(false);
  };

  const start = async () => {
    setMessage('');
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      stream.current = media;
      setOpen(true);
      if (video.current) video.current.srcObject = media;
    } catch {
      setMessage('카메라를 열 수 없어요. 브라우저의 카메라 권한을 확인해 주세요.');
    }
  };

  useEffect(() => {
    if (open && video.current && stream.current) video.current.srcObject = stream.current;
  }, [open]);

  const recognize = async () => {
    const source = video.current;
    if (!source?.videoWidth || ocrBusy.current) return;
    ocrBusy.current = true;
    lastOcr.current = Date.now();
    setBusy(true);
    setMessage('간판 글자를 읽는 중이에요.');
    try {
      const scale = Math.min(1, 960 / Math.max(source.videoWidth, source.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(source.videoWidth * scale);
      canvas.height = Math.round(source.videoHeight * scale);
      canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height);
      const image = canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
      const response = await fetch('/api/ocr/clova', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image, format: 'jpg' }),
      });
      const result: { ok?: boolean; text?: string; message?: string } = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.message ?? '글자를 읽지 못했어요.');
      const readText = result.text ?? '';
      setText(readText);
      if (matchOcrReference(readText, ocrReferences.current)) {
        queueMicrotask(() => setMessage('사전 사진의 글자와 비슷해요. 간판의 목적지와 실제 위치를 구분해 확인해 주세요.'));
      }
      setMessage('읽은 글자를 장소 데이터와 비교했어요. 현재 서 있는 시설 근처를 확인해 주세요.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '인식에 실패했어요.');
    } finally {
      ocrBusy.current = false;
      setBusy(false);
    }
  };

  return (
    <section className="mt-5 rounded-lg border border-line bg-surface p-4" aria-label="카메라로 출발지 찾기">
      <h3 className="text-heading text-ink">카메라로 출발지 찾기</h3>
      <p className="mt-1 text-note text-ink-sub">주변 시설 간판을 읽고, 현재 서 있는 곳을 직접 확인해 주세요.</p>
      <label htmlFor="ocr-start-floor" className="mt-3 flex items-center gap-2 text-note text-ink-sub">
        알고 있는 층
        <select id="ocr-start-floor" value={floor} onChange={(event) => setFloor(event.target.value as FloorId | '')}
          className="rounded-md border border-line bg-surface px-2 py-2 text-ink">
          <option value="">모름</option>
          {(Object.keys(FLOOR_LABELS) as FloorId[]).map((item) =>
            <option key={item} value={item}>{FLOOR_LABELS[item]}</option>)}
        </select>
      </label>
      {open && <video ref={video} autoPlay playsInline muted className="mt-3 aspect-video w-full rounded-md bg-black object-cover" />}
      <div className="mt-3 flex gap-2">
        {open ? (
          <>
            <button id="camera-start-ocr" type="button" onClick={recognize} disabled={busy || configured !== true}
              className="min-h-11 flex-1 rounded-md bg-brand px-3 text-on-color disabled:opacity-50">
              {busy ? '읽는 중…' : '지금 간판 읽기'}
            </button>
            <button type="button" onClick={stop} className="min-h-11 rounded-md border border-line px-3 text-ink">닫기</button>
          </>
        ) : (
          <button type="button" onClick={start} disabled={configured !== true}
            className="min-h-11 rounded-md bg-brand px-4 text-on-color disabled:opacity-50">카메라 켜기</button>
        )}
      </div>
      {configured === false && <p className="mt-2 text-note text-ink-sub">CLOVA OCR 서버 연결을 준비 중이에요.</p>}
      {message && <p aria-live="polite" className="mt-2 text-note text-ink-sub">{message}</p>}
      {imageMatch && STATION.places.filter((place) =>
        imageMatch.landmarkId === `facility:${place.id}` && imageMatch.nodeId === place.routeNodeId
      ).map((place) => <button key={place.id} type="button" onClick={() => onSelect(`facility:${place.id}`)}
        className="mt-3 min-h-12 w-full rounded-md border border-brand p-2 text-left text-brand-press">
        사진 인식: {FLOOR_LABELS[place.floor]} · {place.name} — 이곳을 출발지로 설정
      </button>)}
      {text && <>
        <p className="mt-3 text-note text-ink-sub">읽은 글자 · 잘못 읽힌 부분은 수정할 수 있어요</p>
        <textarea aria-label="OCR이 읽은 글자 수정" value={text} onChange={(event) => setText(event.target.value)}
          rows={3} className="mt-1 w-full rounded-md border border-line bg-surface p-2 text-body text-ink" />
        <p className="mt-2 text-note text-ink-sub">장소 데이터 비교 결과</p>
        {match.status === 'NO_MATCH_ON_FLOOR' && <p className="text-note text-ink-sub">선택한 층에는 일치하는 장소가 없어요. 층을 다시 확인해 주세요.</p>}
        {match.status === 'NO_MATCH' && <p className="text-note text-ink-sub">일치하는 장소가 없어요. 간판을 다시 읽거나 글자를 수정해 주세요.</p>}
        {match.candidates.length > 0 && <ul className="mt-2">
          {match.candidates.map(({ place, matchedTerm, how, routeReady }) => <li key={place.id}>
            <button type="button" disabled={!routeReady} onClick={() => onSelect(`facility:${place.id}`)}
              className="min-h-12 w-full border-t border-line py-2 text-left text-body text-brand-press disabled:text-ink-mute">
              <span className="block">{FLOOR_LABELS[place.floor]} · {place.name}</span>
              <span className="block text-note">{how === 'exact' ? '일치' : '비슷한 글자'}: {matchedTerm} · {routeReady ? '이 근처를 출발지로 설정' : '경로 연결 정보 없음'}</span>
            </button>
          </li>)}
        </ul>}
      </>}
    </section>
  );
}
