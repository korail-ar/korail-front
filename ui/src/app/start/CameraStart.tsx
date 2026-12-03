'use client';

import { useEffect, useRef, useState } from 'react';

import { FLOOR_LABELS } from '@/lib/station/data';
import matchOcrStart from '@/lib/station/ocrStart';
import type { FloorId, StationPlace } from '@/lib/station/types';

interface CameraStartProps {
  onSelect: (id: string) => void;
}

export default function CameraStart({ onSelect }: CameraStartProps) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [open, setOpen] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [floor, setFloor] = useState<FloorId | ''>('');
  const [text, setText] = useState('');
  const [candidates, setCandidates] = useState<StationPlace[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    fetch('/api/ocr/clova', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data: { clova?: { configured?: boolean } }) => setConfigured(Boolean(data.clova?.configured)))
      .catch(() => setConfigured(false));
    return () => stream.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const stop = () => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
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
    if (!source?.videoWidth || busy) return;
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
      const found = matchOcrStart(readText, floor || undefined);
      setCandidates(found);
      setMessage(found.length ? '실제로 서 있는 시설 근처를 확인하고 선택해 주세요.' : '경로에 연결된 시설을 찾지 못했어요. 다른 간판을 비춰 주세요.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '인식에 실패했어요.');
    } finally {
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
            <button type="button" onClick={recognize} disabled={busy || configured !== true}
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
      {text && <p className="mt-2 whitespace-pre-wrap text-note text-ink-sub">읽은 글자: {text}</p>}
      {candidates.length > 0 && <ul className="mt-2">
        {candidates.map((place) => <li key={place.id}>
          <button type="button" onClick={() => onSelect(`facility:${place.id}`)}
            className="min-h-11 w-full border-t border-line py-2 text-left text-body text-brand-press">
            {FLOOR_LABELS[place.floor]} · {place.name} 근처를 출발지로 설정
          </button>
        </li>)}
      </ul>}
    </section>
  );
}
