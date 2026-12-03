'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import Icon from '@/components/Icon/Icon';
import ResultItem from '@/components/ResultItem/ResultItem';
import SearchField from '@/components/SearchField/SearchField';
import { CATEGORY_INFO, FLOOR_LABELS, QUICK_FILTERS, STATION } from '@/lib/station/data';
import matchOcrStart from '@/lib/station/ocrStart';
import { matchOcrReference, type OcrReference } from '@/lib/station/ocrReference';
import { searchPlaces } from '@/lib/station/search';
import type { FloorId } from '@/lib/station/types';
import useJourney from '@/lib/station/useJourney';

interface CameraStartProps {
  onSelect: (id: string) => void;
  variant?: 'inline' | 'fullscreen';
  onClose?: () => void;
}

export default function CameraStart({ onSelect, variant = 'inline', onClose }: CameraStartProps) {
  const router = useRouter();
  const { href } = useJourney();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const worker = useRef<Worker | null>(null);
  const workerBusy = useRef(false);
  const lastImage = useRef('');
  const autoStarted = useRef(false);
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
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<(typeof QUICK_FILTERS)[number]['id'] | null>(null);
  const match = useMemo(() => matchOcrStart(text, floor || undefined), [text, floor]);
  const recognizedPlace = STATION.places.find((place) =>
    imageMatch?.landmarkId === `facility:${place.id}` && imageMatch.nodeId === place.routeNodeId)
    ?? match.candidates.find((candidate) => candidate.routeReady)?.place;
  const filter = QUICK_FILTERS.find((item) => item.id === category);
  let destinations = [] as ReturnType<typeof searchPlaces>;
  if (filter) destinations = STATION.places.filter(filter.matches);
  else if (query.trim()) destinations = searchPlaces(query);
  let recognitionLabel = busy ? '글자 읽는 중…' : '글자 찾는 중…';
  if (recognizedPlace) recognitionLabel = `${recognizedPlace.name} · ${FLOOR_LABELS[recognizedPlace.floor]}`;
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

  // Retry while the camera is warming up; a missed first frame must not wait 12 seconds.
  useEffect(() => {
    if (!open || !configured || recognizedPlace) return undefined;
    const trigger = () => {
      if (!video.current?.videoWidth || ocrBusy.current || Date.now() - lastOcr.current < 11_000) return;
      document.getElementById('camera-start-ocr')?.click();
    };
    video.current?.addEventListener('loadeddata', trigger);
    const timer = window.setInterval(trigger, 750);
    trigger();
    const currentVideo = video.current;
    return () => {
      window.clearInterval(timer);
      currentVideo?.removeEventListener('loadeddata', trigger);
    };
  }, [open, configured, recognizedPlace]);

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

  useEffect(() => {
    if (variant === 'fullscreen' && configured && !autoStarted.current) {
      autoStarted.current = true;
      start();
    }
  }, [configured, variant]);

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
      const placeMatch = matchOcrStart(readText, floorRef.current || undefined);
      if (placeMatch.candidates.some((candidate) => candidate.routeReady)) {
        setMessage('시설을 찾았습니다. 표시된 현위치가 맞는지 확인해 주세요.');
      } else if (matchOcrReference(readText, ocrReferences.current)) {
        setMessage('사전 사진의 글자와 비슷해요. 표시된 현위치를 확인해 주세요.');
      } else if (readText) {
        setMessage('글자는 읽었지만 위치와 일치하는 시설을 찾지 못했어요. 간판을 다시 비춰 주세요.');
      } else {
        setMessage('글자가 보이지 않습니다. 간판을 화면 중앙에 맞춰 주세요.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '인식에 실패했어요.');
    } finally {
      ocrBusy.current = false;
      setBusy(false);
    }
  };

  if (variant === 'fullscreen') {
    return (
      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-gradient-to-b from-[#4b5563] to-[#1f2937] text-white" aria-label="현위치 찾기 카메라">
        <video ref={video} autoPlay playsInline muted
          className={`absolute inset-0 h-full w-full object-cover ${open ? '' : 'opacity-0'}`} />
        <div className="pointer-events-none absolute inset-0 bg-black/20" aria-hidden="true" />
        <header className="relative z-10 flex items-center gap-3 px-4 pt-4">
          <button type="button" onClick={() => { stop(); onClose?.(); }} aria-label="카메라 닫기"
            className="flex size-10 items-center justify-center rounded-xl bg-[#1f2937]/80 text-white">
            <span aria-hidden="true" className="text-[28px] leading-none">×</span>
          </button>
          <h1 className="text-[16px] font-bold">현위치 찾기</h1>
        </header>
        <div className="pointer-events-none absolute inset-x-10 top-[22%] h-[38%]" aria-hidden="true">
          <span className="absolute top-0 left-0 h-7 w-7 border-t-[3px] border-l-[3px] border-white" />
          <span className="absolute top-0 right-0 h-7 w-7 border-t-[3px] border-r-[3px] border-white" />
          <span className="absolute bottom-0 left-0 h-7 w-7 border-b-[3px] border-l-[3px] border-white" />
          <span className="absolute right-0 bottom-0 h-7 w-7 border-r-[3px] border-b-[3px] border-white" />
          <span className={`absolute top-[26%] left-1/2 -translate-x-1/2 rounded-lg px-2.5 py-1 text-[12px] font-bold whitespace-nowrap ${recognizedPlace ? 'bg-[#16a34a]' : 'bg-brand'}`}>
            {recognitionLabel}
          </span>
          <span className={`absolute top-[38%] left-1/2 h-[70px] w-[235px] -translate-x-1/2 rounded-[10px] border-[3px] ${recognizedPlace ? 'border-[#22c55e] bg-[#22c55e]/15' : 'border-dashed border-white bg-brand/15'}`} />
        </div>
        <button id="camera-start-ocr" type="button" onClick={recognize}
          disabled={busy || configured !== true} className="sr-only">간판 글자 읽기</button>
        <section className="relative z-10 mt-auto rounded-t-[24px] bg-surface px-5 pt-2.5 pb-[max(34px,env(safe-area-inset-bottom))] text-ink shadow-[0_-4px_20px_rgba(0,0,0,0.12)]" aria-label="카메라 안내">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#d5dae3]" aria-hidden="true" />
          {recognizedPlace && (
            <div className="mb-3 rounded-[14px] bg-[#fff8db] px-3.5 py-3">
              <p className="text-[11px] font-medium text-[#8a6d00]">현위치</p>
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[16px] text-ink">{recognizedPlace.name} · {FLOOR_LABELS[recognizedPlace.floor]}</strong>
                <button type="button" onClick={() => { setText(''); setImageMatch(null); setMessage(''); }}
                  className="shrink-0 text-[13px] font-bold text-brand">다시 비추기</button>
              </div>
            </div>
          )}
          {recognizedPlace && (
            <div>
              <h2 className="mb-2 text-[20px] font-bold">목적지 검색</h2>
              <SearchField label="목적지 검색" placeholder="목적지나 시설 이름 검색" value={query}
                onChange={(event) => { setQuery(event.target.value); setCategory(null); }}
                onClear={() => setQuery('')} />
              {!query && <div role="group" aria-label="바로가기" className="mt-3 flex gap-2">
                {QUICK_FILTERS.map((item) => <button key={item.id} type="button"
                  onClick={() => setCategory(item.id)}
                  className="flex min-w-0 flex-1 items-center justify-center gap-1 rounded-[14px] bg-[#f3f5f9] py-3.5 text-[14px] font-bold">
                  <Icon name={item.icon} size={20} />{item.label}
                </button>)}
              </div>}
              {(query || filter) && <ul className="mt-2 max-h-44 overflow-y-auto">
                {destinations.map((place) => <li key={place.id}>
                  <ResultItem icon={CATEGORY_INFO[place.category].icon} name={place.name}
                    meta={FLOOR_LABELS[place.floor]}
                    onClick={() => router.push(href('/route', { start: `facility:${recognizedPlace.id}`, to: place.id }))} />
                </li>)}
                {destinations.length === 0 && <li className="py-3 text-[14px] text-ink-sub">검색 결과가 없습니다.</li>}
              </ul>}
            </div>
          )}
          {!recognizedPlace && <h2 className="text-[20px] leading-[28px] font-bold">주변 간판을 비춰주세요</h2>}
          {!recognizedPlace && <p className="mt-2 text-[14px] text-ink-sub">글자가 보이면 자동으로 현위치를 찾아요.</p>}
          {message && <p aria-live="polite" className="mt-3 text-[13px] text-ink-sub">{message}</p>}
          {!open && configured && <button type="button" onClick={start}
            className="mt-3 text-[14px] font-bold text-brand-press">카메라 다시 켜기</button>}
          {!workerReady && open && <button type="button" onClick={recognize} disabled={busy}
            className="mt-3 text-[14px] font-bold text-brand-press">지금 간판 읽기</button>}
          {!recognizedPlace && imageMatch && STATION.places.filter((place) =>
            imageMatch.landmarkId === `facility:${place.id}` && imageMatch.nodeId === place.routeNodeId
          ).map((place) => <button key={place.id} type="button" onClick={() => onSelect(`facility:${place.id}`)}
            className="mt-3 min-h-12 w-full rounded-md border border-brand px-3 text-left text-brand-press">
            {FLOOR_LABELS[place.floor]} · {place.name}에서 출발하기
          </button>)}
          {!recognizedPlace && text && match.candidates.length > 0 && <ul className="mt-3 max-h-36 overflow-y-auto">
            {match.candidates.filter((item) => item.routeReady).slice(0, 3).map(({ place }) =>
              <li key={place.id}><button type="button" onClick={() => onSelect(`facility:${place.id}`)}
                className="min-h-11 w-full border-t border-line text-left text-[14px] text-brand-press">
                {FLOOR_LABELS[place.floor]} · {place.name} 근처에 있다면 선택
              </button></li>)}
          </ul>}
        </section>
      </main>
    );
  }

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
