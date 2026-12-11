'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';

import { FLOOR_LABELS, STATION } from '@/lib/station/data';
import matchOcrStart from '@/lib/station/ocrStart';
import { matchOcrReference, type OcrReference } from '@/lib/station/ocrReference';
import type { FloorId } from '@/lib/station/types';
import useJourney from '@/lib/station/useJourney';

interface CameraStartProps {
  onSelect: (id: string) => void;
  variant?: 'inline' | 'fullscreen';
  recovering?: boolean;
  onClose?: () => void;
}

function frameAsJpeg(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) => {
    window.setTimeout(
      () =>
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('Frame encoding failed'));
              return;
            }
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
            reader.onerror = () => reject(new Error('Frame reading failed'));
            reader.readAsDataURL(blob);
          },
          'image/jpeg',
          0.6,
        ),
      0,
    );
  });
}

export default function CameraStart({
  onSelect,
  variant = 'inline',
  recovering = false,
  onClose,
}: CameraStartProps) {
  const { href, params } = useJourney();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const worker = useRef<Worker | null>(null);
  const workerBusy = useRef(false);
  const lastImage = useRef('');
  const autoStarted = useRef(false);
  const lastOcr = useRef(0);
  const ocrBusy = useRef(false);
  const ocrReferences = useRef<Record<string, OcrReference>>({});
  const capturedSample = useRef<{ id: string; token: string } | null>(null);
  const capturedOrb = useRef<{ id: string; token: string } | null>(null);
  const chosenFacility = useRef<number | null>(null);
  const captureSequence = useRef(0);
  const orbSequence = useRef(0);
  const latestOrbSampleId = useRef(0);
  const lastOrbCollection = useRef(0);
  const orbFrames = useRef(new Map<number, Promise<string>>());
  const [workerReady, setWorkerReady] = useState(false);
  const [imageMatch, setImageMatch] = useState<{
    landmarkId: string;
    nodeId: string;
    sha256: string;
  } | null>(null);
  const [open, setOpen] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [floor, setFloor] = useState<FloorId | ''>('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [ocrNoText, setOcrNoText] = useState(false);
  const match = useMemo(() => matchOcrStart(text, floor || undefined), [text, floor]);
  const recognizedPlace =
    STATION.places.find(
      (place) =>
        imageMatch?.landmarkId === `facility:${place.id}` &&
        imageMatch.nodeId === place.routeNodeId,
    ) ?? (recovering && match.candidates.length !== 1
      ? undefined
      : match.candidates.find((candidate) => candidate.routeReady)?.place);
  let recognitionLabel = '글자 찾는 중…';
  if (ocrNoText) recognitionLabel = '글자를 찾지 못했어요';
  if (busy) recognitionLabel = '글자 읽는 중…';
  if (recognizedPlace)
    recognitionLabel = `${recognizedPlace.name} · ${FLOOR_LABELS[recognizedPlace.floor]}`;
  let recognitionColor = 'bg-brand';
  if (ocrNoText) recognitionColor = 'bg-[#f59e0b]';
  if (recognizedPlace) recognitionColor = 'bg-[#16a34a]';
  let cameraHint = '글자가 보이면 자동으로 현위치를 찾아요.';
  if (recovering) cameraHint = '현재 위치를 다시 찾으면 여기서부터 안내를 이어갈게요.';
  if (ocrNoText) cameraHint = '화장실처럼 간판이 없는 곳이라면 지금 있는 곳을 직접 골라 주세요.';
  const floorRef = useRef(floor);
  useEffect(() => {
    floorRef.current = floor;
  }, [floor]);

  useEffect(() => {
    const imageWorker = new Worker('/landmark-worker.js');
    worker.current = imageWorker;
    imageWorker.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        setWorkerReady(true);
        return;
      }
      workerBusy.current = false;
      const frame = orbFrames.current.get(data.id);
      if (frame) {
        orbFrames.current.delete(data.id);
        frame
          .then((image) =>
            image
              ? fetch('/api/recognition-collection', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    image,
                    engine: 'ORB',
                    status: data.status === 'MATCH' ? 'SUCCESS' : 'FAILURE',
                    candidateIds: (data.candidates ?? []).flatMap(
                      (candidate: { landmarkId?: string; verificationStatus?: string }) => {
                        const id =
                          candidate.verificationStatus === 'VERIFIED'
                            ? /^facility:(\d+)$/.exec(candidate.landmarkId ?? '')?.[1]
                            : null;
                        return id ? [Number(id)] : [];
                      },
                    ),
                    text: '',
                    confidence: null,
                    fields: [],
                    error: data.type === 'error' ? data.message : null,
                    orbStatus: data.type === 'error' ? 'ERROR' : data.status,
                    orbElapsedMs: data.elapsedMs ?? null,
                    orbCandidateHash: data.candidates?.[0]?.sha256 ?? null,
                  }),
                })
              : null,
          )
          .then((response) => (response?.ok ? response.json() : null))
          .then((saved: { id: string; confirmationToken: string } | null) => {
            if (!saved || latestOrbSampleId.current !== data.id) return;
            capturedOrb.current = { id: saved.id, token: saved.confirmationToken };
            if (chosenFacility.current !== null) {
              fetch(`/api/recognition-collection/${saved.id}/confirm`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  token: saved.confirmationToken,
                  facilityId: chosenFacility.current,
                }),
              }).catch(() => {});
            }
          })
          .catch(() => {});
      }
      if (data.type === 'error') {
        setWorkerReady(false);
        return;
      }
      const candidate = data.candidates?.[0];
      if (
        data.status === 'MATCH' &&
        candidate?.verificationStatus === 'VERIFIED' &&
        STATION.places.some(
          (place) =>
            candidate.landmarkId === `facility:${place.id}` &&
            candidate.nodeId === place.routeNodeId,
        )
      ) {
        if (lastImage.current !== candidate.sha256) {
          lastImage.current = candidate.sha256;
          setImageMatch(candidate);
          setMessage('사진으로 시설을 찾았어요. 출발 위치를 확인해 주세요.');
        }
      }
    };
    imageWorker.postMessage({ type: 'init' });
    return () => {
      imageWorker.terminate();
      worker.current = null;
    };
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
      orbSequence.current += 1;
      const id = orbSequence.current;
      if (
        lastOrbCollection.current === 0 ||
        performance.now() - lastOrbCollection.current >= 30_000
      ) {
        lastOrbCollection.current = performance.now();
        latestOrbSampleId.current = id;
        capturedOrb.current = null;
        orbFrames.current.set(
          id,
          frameAsJpeg(canvas).catch(() => ''),
        );
      }
      worker.current?.postMessage(
        {
          type: 'recognize',
          id,
          pixels,
          width: canvas.width,
          height: canvas.height,
          floor: floorRef.current || null,
        },
        [pixels],
      );
    }, 650);
    return () => window.clearInterval(timer);
  }, [open, workerReady]);

  // Retry while the camera is warming up; a missed first frame must not wait 12 seconds.
  useEffect(() => {
    if (!open || !configured || recognizedPlace || ocrNoText) return undefined;
    const trigger = () => {
      if (
        !video.current?.videoWidth ||
        ocrBusy.current ||
        (lastOcr.current > 0 && performance.now() - lastOcr.current < 11_000)
      )
        return;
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
  }, [open, configured, recognizedPlace, ocrNoText]);

  useEffect(() => {
    fetch('/landmarks/ocr-cache.json')
      .then((response) => response.json())
      .then((references: Record<string, OcrReference>) => {
        ocrReferences.current = references;
      })
      .catch(() => {});
    fetch('/api/ocr/clova', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data: { clova?: { configured?: boolean } }) =>
        setConfigured(Boolean(data.clova?.configured)),
      )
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

  const confirmChoice = (id: number, navigate = true) => {
    chosenFacility.current = id;
    [capturedSample.current, capturedOrb.current]
      .filter((sample) => sample !== null)
      .forEach((sample) => {
        fetch(`/api/recognition-collection/${sample.id}/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: sample.token, facilityId: id }),
        }).catch(() => {});
      });
    if (navigate) onSelect(`facility:${id}`);
  };

  const start = async () => {
    setMessage('');
    setOcrNoText(false);
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      stream.current = media;
      setOpen(true);
      if (video.current) video.current.srcObject = media;
    } catch {
      setMessage('카메라를 열 수 없어요. 브라우저의 카메라 권한을 확인해 주세요.');
    }
  };

  const restart = () => {
    stop();
    setText('');
    lastOcr.current = 0;
    start();
  };

  useEffect(() => {
    if (open && video.current && stream.current) video.current.srcObject = stream.current;
  }, [open]);

  useEffect(() => {
    if (variant === 'fullscreen' && configured !== null && !autoStarted.current) {
      autoStarted.current = true;
      start();
    }
  }, [configured, variant]);

  const recognize = async () => {
    const source = video.current;
    if (!source?.videoWidth || ocrBusy.current) return;
    ocrBusy.current = true;
    captureSequence.current += 1;
    const sequence = captureSequence.current;
    capturedSample.current = null;
    chosenFacility.current = null;
    lastOcr.current = performance.now();
    setBusy(true);
    setMessage('간판 글자를 읽는 중이에요.');
    let image = '';
    let collectionQueued = false;
    try {
      const scale = Math.min(1, 960 / Math.max(source.videoWidth, source.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(source.videoWidth * scale);
      canvas.height = Math.round(source.videoHeight * scale);
      canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height);
      [, image] = canvas.toDataURL('image/jpeg', 0.7).split(',');
      const response = await fetch('/api/ocr/clova', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image, format: 'jpg' }),
      });
      const result: {
        ok?: boolean;
        text?: string;
        message?: string;
        confidence?: number | null;
        upstreamMs?: number;
        fields?: { text: string; vertices: { x: number; y: number }[] }[];
      } = await response.json();
      const readText = result.text ?? '';
      const placeMatch = matchOcrStart(readText, floorRef.current || undefined);
      const candidates = result.ok ? placeMatch.candidates : [];
      const matched = candidates.some((candidate) => candidate.routeReady);
      collectionQueued = true;
      fetch('/api/recognition-collection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image,
          status: matched ? 'SUCCESS' : 'FAILURE',
          candidateIds: candidates.map((candidate) => candidate.place.id),
          text: readText,
          confidence: result.confidence ?? null,
          fields: result.fields ?? [],
          ocrUpstreamMs: result.upstreamMs ?? null,
          error: result.ok ? null : (result.message ?? 'OCR failed'),
        }),
      })
        .then((saved) => (saved.ok ? saved.json() : null))
        .then((saved: { id: string; confirmationToken: string } | null) => {
          if (!saved || captureSequence.current !== sequence) return;
          capturedSample.current = { id: saved.id, token: saved.confirmationToken };
          if (chosenFacility.current !== null) {
            fetch(`/api/recognition-collection/${saved.id}/confirm`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                token: saved.confirmationToken,
                facilityId: chosenFacility.current,
              }),
            }).catch(() => {});
          }
        })
        .catch(() => {});
      if (!response.ok || !result.ok) throw new Error(result.message ?? '글자를 읽지 못했어요.');
      setText(readText);
      setOcrNoText(!readText.trim());
      const recoveryCandidate = candidates.length === 1 ? candidates[0] : null;
      if (recovering && recoveryCandidate?.routeReady && recoveryCandidate.how === 'exact'
        && recoveryCandidate.matchKind !== 'namePart') {
        stop();
        confirmChoice(recoveryCandidate.place.id);
        return;
      }
      if (matched) {
        setMessage('시설을 찾았습니다. 표시된 현위치가 맞는지 확인해 주세요.');
      } else if (matchOcrReference(readText, ocrReferences.current)) {
        setMessage('사전 사진의 글자와 비슷해요. 표시된 현위치를 확인해 주세요.');
      } else if (readText.trim()) {
        setMessage(
          '글자는 읽었지만 위치와 일치하는 시설을 찾지 못했어요. 간판을 다시 비춰 주세요.',
        );
      } else {
        setMessage('');
      }
    } catch (error) {
      if (image && !collectionQueued) {
        fetch('/api/recognition-collection', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            image,
            status: 'FAILURE',
            candidateIds: [],
            text: '',
            fields: [],
            confidence: null,
            error: error instanceof Error ? error.message : 'OCR request failed',
          }),
        }).catch(() => {});
      }
      setMessage(error instanceof Error ? error.message : '인식에 실패했어요.');
    } finally {
      ocrBusy.current = false;
      setBusy(false);
    }
  };

  if (variant === 'fullscreen') {
    return (
      <main
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-gradient-to-b from-[#4b5563] to-[#1f2937] text-white"
        aria-label="현위치 찾기 카메라"
      >
        <video
          ref={video}
          autoPlay
          playsInline
          muted
          className={`absolute inset-0 h-full w-full object-cover ${open ? '' : 'opacity-0'}`}
        />
        <div className="bg-black/20 pointer-events-none absolute inset-0" aria-hidden="true" />
        <header className="relative z-10 flex items-center gap-3 px-4 pt-4">
          <button
            type="button"
            onClick={() => {
              stop();
              onClose?.();
            }}
            aria-label="카메라 닫기"
            className="flex size-10 items-center justify-center rounded-xl bg-[#1f2937]/80 text-white"
          >
            <span aria-hidden="true" className="text-[28px] leading-none">
              ×
            </span>
          </button>
          <h1 className="text-[16px] font-bold">
            {recovering ? '현재 위치 다시 찾기' : '현위치 찾기'}
          </h1>
        </header>
        <div
          className="pointer-events-none absolute inset-x-10 top-[22%] h-[38%]"
          aria-hidden="true"
        >
          <span className="absolute top-0 left-0 h-7 w-7 border-t-[3px] border-l-[3px] border-white" />
          <span className="absolute top-0 right-0 h-7 w-7 border-t-[3px] border-r-[3px] border-white" />
          <span className="absolute bottom-0 left-0 h-7 w-7 border-b-[3px] border-l-[3px] border-white" />
          <span className="absolute right-0 bottom-0 h-7 w-7 border-r-[3px] border-b-[3px] border-white" />
          <span
            className={`absolute top-[26%] left-1/2 -translate-x-1/2 rounded-lg px-2.5 py-1 text-[12px] font-bold whitespace-nowrap ${recognitionColor}`}
          >
            {recognitionLabel}
          </span>
          {!ocrNoText && (
            <span
              className={`absolute top-[38%] left-1/2 h-[70px] w-[235px] -translate-x-1/2 rounded-[10px] border-[3px] ${recognizedPlace ? 'border-[#22c55e] bg-[#22c55e]/15' : 'border-dashed border-white bg-brand/15'}`}
            />
          )}
        </div>
        <button
          id="camera-start-ocr"
          type="button"
          onClick={recognize}
          disabled={busy || configured !== true}
          className="sr-only"
        >
          간판 글자 읽기
        </button>
        <section
          className="relative z-10 mt-auto rounded-t-[24px] bg-surface px-5 pt-2.5 pb-[max(34px,env(safe-area-inset-bottom))] text-ink shadow-[0_-4px_20px_rgba(0,0,0,0.12)]"
          aria-label="카메라 안내"
        >
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#d5dae3]" aria-hidden="true" />
          {recognizedPlace && (
            <div className="mb-3 rounded-[14px] bg-[#fff8db] px-3.5 py-3">
              <p className="text-[11px] font-medium text-[#8a6d00]">
                {recovering ? '다시 찾은 위치' : '현위치'}
              </p>
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[16px] text-ink">
                  {recognizedPlace.name} · {FLOOR_LABELS[recognizedPlace.floor]}
                </strong>
                <button
                  type="button"
                  onClick={() => {
                    setText('');
                    setImageMatch(null);
                    setMessage('');
                  }}
                  className="shrink-0 text-[13px] font-bold text-brand"
                >
                  다시 비추기
                </button>
              </div>
            </div>
          )}
          {recognizedPlace && (
            <>
              <p className="mb-3 text-[15px] font-bold text-ink">
                {recovering
                  ? '현위치를 찾았어요. 기존 목적지까지 다시 안내할게요.'
                  : '현위치를 찾았어요. 이제 목적지만 고르면 돼요.'}
              </p>
              <div className="mb-3 h-1 rounded-full bg-[#e2e8f0]" aria-hidden="true">
                <div className="h-full w-3/5 rounded-full bg-brand" />
              </div>
            </>
          )}
          {recognizedPlace &&
            (recovering ? (
              <button
                type="button"
                onClick={() => {
                  stop();
                  confirmChoice(recognizedPlace.id);
                }}
                className="flex min-h-11 w-full items-center justify-center rounded-[10px] bg-brand text-[15px] font-bold text-on-color"
              >
                여기서 다시 안내받기
              </button>
            ) : (
              <Link
                href={href('/search', { start: `facility:${recognizedPlace.id}` })}
                onClick={() => {
                  confirmChoice(recognizedPlace.id, false);
                  stop();
                }}
                className="flex min-h-11 w-full items-center justify-center rounded-[10px] bg-brand text-[15px] font-bold text-on-color"
              >
                목적지 고르기
              </Link>
            ))}
          {!recognizedPlace && (
            <h2 className="text-[20px] leading-[28px] font-bold">
              {ocrNoText ? '간판 글자를 찾지 못했어요' : '주변 간판을 비춰주세요'}
            </h2>
          )}
          {!recognizedPlace && <p className="mt-2 text-[14px] text-ink-sub">{cameraHint}</p>}
          {ocrNoText && !recognizedPlace && (
            <p className="mt-2 text-[12px] text-ink-sub">
              매장 간판 · 출구 번호 · 타는 곳 번호를 비추면 잘 찾아요
            </p>
          )}
          {message && !recognizedPlace && !ocrNoText && (
            <p aria-live="polite" className="mt-3 text-[13px] text-ink-sub">
              {message}
            </p>
          )}
          {!recognizedPlace && (
            <Link
              href={href('/start/manual', { next: params.get('next') ?? '/camera' }, [
                'start',
                'to',
                'platform',
                'mode',
              ])}
              onClick={stop}
              className={
                ocrNoText
                  ? 'mt-3 flex min-h-13 w-full items-center justify-center rounded-[10px] bg-brand text-[15px] font-bold text-on-color'
                  : 'mt-3 flex min-h-11 w-full items-center justify-center gap-1 text-center text-[14px] font-bold text-brand-press'
              }
            >
              {ocrNoText ? (
                '출발지 직접 고르기'
              ) : (
                <>
                  <span>간판이 없나요?</span> <span>출발지 직접 고르기</span>
                </>
              )}
            </Link>
          )}
          {ocrNoText && !recognizedPlace && (
            <button
              type="button"
              onClick={restart}
              className="mt-2 flex min-h-11 w-full items-center justify-center text-[14px] font-bold text-brand-press"
            >
              다시 비춰볼게요
            </button>
          )}
          {!recognizedPlace &&
            imageMatch &&
            STATION.places
              .filter(
                (place) =>
                  imageMatch.landmarkId === `facility:${place.id}` &&
                  imageMatch.nodeId === place.routeNodeId,
              )
              .map((place) => (
                <button
                  key={place.id}
                  type="button"
                  onClick={() => confirmChoice(place.id)}
                  className="mt-3 min-h-12 w-full rounded-md border border-brand px-3 text-left text-brand-press"
                >
                  {FLOOR_LABELS[place.floor]} · {place.name}에서 출발하기
                </button>
              ))}
          {!recognizedPlace && text && match.candidates.length > 0 && (
            <ul className="mt-3 max-h-36 overflow-y-auto">
              {match.candidates
                .filter((item) => item.routeReady)
                .slice(0, 3)
                .map(({ place }) => (
                  <li key={place.id}>
                    <button
                      type="button"
                      onClick={() => confirmChoice(place.id)}
                      className="min-h-11 w-full border-t border-line text-left text-[14px] text-brand-press"
                    >
                      {FLOOR_LABELS[place.floor]} · {place.name} 근처에 있다면 선택
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </section>
      </main>
    );
  }

  return (
    <section
      className="mt-5 rounded-lg border border-line bg-surface p-4"
      aria-label="카메라로 출발지 찾기"
    >
      <h3 className="text-heading text-ink">카메라로 출발지 찾기</h3>
      <p className="mt-1 text-note text-ink-sub">
        주변 시설 간판을 읽고, 현재 서 있는 곳을 직접 확인해 주세요.
      </p>
      <label
        htmlFor="ocr-start-floor"
        className="mt-3 flex items-center gap-2 text-note text-ink-sub"
      >
        알고 있는 층
        <select
          id="ocr-start-floor"
          value={floor}
          onChange={(event) => setFloor(event.target.value as FloorId | '')}
          className="rounded-md border border-line bg-surface px-2 py-2 text-ink"
        >
          <option value="">모름</option>
          {(Object.keys(FLOOR_LABELS) as FloorId[]).map((item) => (
            <option key={item} value={item}>
              {FLOOR_LABELS[item]}
            </option>
          ))}
        </select>
      </label>
      {open && (
        <video
          ref={video}
          autoPlay
          playsInline
          muted
          className="bg-black mt-3 aspect-video w-full rounded-md object-cover"
        />
      )}
      <div className="mt-3 flex gap-2">
        {open ? (
          <>
            <button
              id="camera-start-ocr"
              type="button"
              onClick={recognize}
              disabled={busy || configured !== true}
              className="min-h-11 flex-1 rounded-md bg-brand px-3 text-on-color disabled:opacity-50"
            >
              {busy ? '읽는 중…' : '지금 간판 읽기'}
            </button>
            <button
              type="button"
              onClick={stop}
              className="min-h-11 rounded-md border border-line px-3 text-ink"
            >
              닫기
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={start}
            className="min-h-11 rounded-md bg-brand px-4 text-on-color"
          >
            카메라 켜기
          </button>
        )}
      </div>
      {configured === false && (
        <p className="mt-2 text-note text-ink-sub">
          CLOVA OCR 서버 연결을 준비 중이에요. 사진 인식은 사용할 수 있어요.
        </p>
      )}
      {message && (
        <p aria-live="polite" className="mt-2 text-note text-ink-sub">
          {message}
        </p>
      )}
      {imageMatch &&
        STATION.places
          .filter(
            (place) =>
              imageMatch.landmarkId === `facility:${place.id}` &&
              imageMatch.nodeId === place.routeNodeId,
          )
          .map((place) => (
            <button
              key={place.id}
              type="button"
              onClick={() => confirmChoice(place.id)}
              className="mt-3 min-h-12 w-full rounded-md border border-brand p-2 text-left text-brand-press"
            >
              사진 인식: {FLOOR_LABELS[place.floor]} · {place.name} — 이곳을 출발지로 설정
            </button>
          ))}
      {text && (
        <>
          <p className="mt-3 text-note text-ink-sub">
            읽은 글자 · 잘못 읽힌 부분은 수정할 수 있어요
          </p>
          <textarea
            aria-label="OCR이 읽은 글자 수정"
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={3}
            className="mt-1 w-full rounded-md border border-line bg-surface p-2 text-body text-ink"
          />
          <p className="mt-2 text-note text-ink-sub">장소 데이터 비교 결과</p>
          {match.status === 'NO_MATCH_ON_FLOOR' && (
            <p className="text-note text-ink-sub">
              선택한 층에는 일치하는 장소가 없어요. 층을 다시 확인해 주세요.
            </p>
          )}
          {match.status === 'NO_MATCH' && (
            <p className="text-note text-ink-sub">
              일치하는 장소가 없어요. 간판을 다시 읽거나 글자를 수정해 주세요.
            </p>
          )}
          {match.candidates.length > 0 && (
            <ul className="mt-2">
              {match.candidates.map(({ place, matchedTerm, how, routeReady }) => (
                <li key={place.id}>
                  <button
                    type="button"
                    disabled={!routeReady}
                    onClick={() => confirmChoice(place.id)}
                    className="min-h-12 w-full border-t border-line py-2 text-left text-body text-brand-press disabled:text-ink-mute"
                  >
                    <span className="block">
                      {FLOOR_LABELS[place.floor]} · {place.name}
                    </span>
                    <span className="block text-note">
                      {how === 'exact' ? '일치' : '비슷한 글자'}: {matchedTerm} ·{' '}
                      {routeReady ? '이 근처를 출발지로 설정' : '경로 연결 정보 없음'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
