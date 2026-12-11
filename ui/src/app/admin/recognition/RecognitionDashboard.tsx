'use client';

import { useEffect, useMemo, useState } from 'react';

import type { CollectedRecognition } from '@/lib/server/recognitionStore';
import type { FacilityInventory, RecognitionSample } from '@/lib/station/recognitionInventory';

interface Inventory {
  facilities: FacilityInventory[];
  unclassified: RecognitionSample[];
  totalOcr: number;
  totalOrb: number;
  unmappedOcr: number;
  duplicateGroups: number;
}

interface Props {
  configured: boolean;
  authenticated: boolean;
  inventory: Inventory | null;
  collected: CollectedRecognition[];
  archiveAvailable: boolean;
  indexUpdated: string | null;
  storageStatus: { mode: string; writable: boolean; persistentVerified: boolean } | null;
}

type Selected = { kind: 'facility'; id: number } | { kind: 'unclassified' };

const statusLabel: Record<CollectedRecognition['status'], string> = { SUCCESS: '인식 성공', FAILURE: '인식 실패' };
const reviewLabel: Record<CollectedRecognition['reviewStatus'], string> = { PENDING: '검수 대기', APPROVED: '승인', REJECTED: '제외' };

export default function RecognitionDashboard({ configured, authenticated, inventory, collected: initial,
  archiveAvailable, indexUpdated, storageStatus }: Props) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [records, setRecords] = useState(initial);
  const [floor, setFloor] = useState('ALL');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Selected>({ kind: 'unclassified' });
  const [activeImage, setActiveImage] = useState<string | null>(null);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [dataFilter, setDataFilter] = useState('ALL');

  useEffect(() => {
    if (!authenticated) return undefined;
    const refresh = () => fetch('/api/admin/recognition', { cache: 'no-store' })
      .then((response) => response.ok ? response.json() : null)
      .then((data: { records?: CollectedRecognition[] } | null) => {
        if (data?.records) setRecords(data.records);
      }).catch(() => {});
    const timer = window.setInterval(refresh, 15_000);
    return () => window.clearInterval(timer);
  }, [authenticated]);

  const facilities = inventory?.facilities ?? [];
  const activeRecords = records.filter((record) => record.reviewStatus !== 'REJECTED');
  const collectedByFacility = useMemo(() => {
    const grouped = new Map<number, CollectedRecognition[]>();
    records.forEach((record) => {
      if (record.facilityId === null || record.reviewStatus === 'REJECTED') return;
      grouped.set(record.facilityId, [...(grouped.get(record.facilityId) ?? []), record]);
    });
    return grouped;
  }, [records]);
  const unclassified = activeRecords.filter((record) => record.facilityId === null);
  const collectedFacilityCount = facilities.filter((facility) =>
    facility.samples.length + (collectedByFacility.get(facility.id)?.length ?? 0) > 0).length;
  const filtered = facilities.filter((facility) => (floor === 'ALL' || facility.floor === floor)
    && (!query || `${facility.name} ${facility.id}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())));
  const detailFacility = selected.kind === 'facility' ? facilities.find((item) => item.id === selected.id) : null;
  const detailRecords = detailFacility ? collectedByFacility.get(detailFacility.id) ?? [] : unclassified;
  const detailLegacy = detailFacility?.samples ?? (selected.kind === 'unclassified' ? inventory?.unclassified ?? [] : []);
  const shownRecords = detailRecords.filter((record) => dataFilter === 'ALL'
    || dataFilter === `${record.engine ?? 'OCR'}_${record.status}`);
  const shownLegacy = dataFilter === 'ALL' ? detailLegacy : [];

  async function login(event: React.FormEvent) {
    event.preventDefault();
    const response = await fetch('/api/admin/recognition/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }),
    });
    if (response.ok) window.location.reload();
    else setError((await response.json()).error ?? '로그인에 실패했습니다.');
  }

  async function review(record: CollectedRecognition, reviewStatus: CollectedRecognition['reviewStatus']) {
    setSaving(record.id);
    const value = assignments[record.id] ?? (record.facilityId === null ? '' : String(record.facilityId));
    const facilityId = value ? Number(value) : null;
    const response = await fetch(`/api/admin/recognition/${record.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ facilityId, reviewStatus }),
    });
    if (response.ok) {
      const data: { record: CollectedRecognition } = await response.json();
      setRecords((current) => current.map((item) => item.id === record.id ? data.record : item));
      setError('');
    } else setError('검수 결과를 저장하지 못했습니다.');
    setSaving(null);
  }

  if (!authenticated) return <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center bg-bg p-6 text-ink">
    <p className="text-sm font-semibold text-brand">KORAIL · 인식 데이터</p>
    <h1 className="mt-2 text-2xl font-bold">관리자 로그인</h1>
    <p className="mt-2 text-sm text-ink-sub">수집 이미지와 인식 결과는 관리자만 볼 수 있습니다.</p>
    {configured ? <form onSubmit={login} className="mt-6 flex flex-col gap-3">
      <input type="password" autoComplete="current-password" aria-label="관리자 암호" value={password}
        onChange={(event) => setPassword(event.target.value)} className="rounded-xl border border-line bg-surface px-4 py-3" />
      <button type="submit" className="rounded-xl bg-brand px-4 py-3 font-bold text-on-color">로그인</button>
    </form> : <p className="mt-6 rounded-xl bg-surface p-4 text-sm">서버에 RECOGNITION_ADMIN_PASSWORD를 설정해야 관리 페이지를 사용할 수 있습니다.</p>}
    {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
  </main>;

  if (!inventory) return null;
  return <main className="min-h-0 flex-1 overflow-y-auto bg-bg p-4 text-ink md:p-8">
    <div className="mx-auto max-w-7xl">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-sm font-semibold text-brand">대전역 · 인식 데이터 관리</p>
          <h1 className="mt-1 text-2xl font-bold md:text-3xl">OCR · 이미지 특징점 수집 현황</h1>
          <p className="mt-2 text-sm text-ink-sub">수집량은 인식 정확도가 아닙니다. 기존 사진의 시설 위치 연결은 아직 검증되지 않았습니다.</p>
        </div>
        <p className="text-xs text-ink-sub">기존 인덱스 갱신: {indexUpdated ? new Date(indexUpdated).toLocaleString('ko-KR') : '확인 불가'}<br />
          최근 수집: {activeRecords[0] ? new Date(activeRecords[0].createdAt).toLocaleString('ko-KR') : '없음'}</p>
      </header>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ['등록 시설', facilities.length], ['수집 시설', collectedFacilityCount],
          ['미수집 시설', facilities.length - collectedFacilityCount], ['OCR · 이미지 자료', `${inventory.totalOcr + activeRecords.length} · ${inventory.totalOrb + activeRecords.filter((item) => item.imageStored).length}`],
        ].map(([label, value]) => <div key={label} className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
          <p className="text-sm text-ink-sub">{label}</p><strong className="mt-2 block text-2xl">{value}</strong>
        </div>)}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-xs text-ink-sub">
        <span className="rounded-full bg-surface px-3 py-2">저장소: {storageStatus?.mode ?? '확인 불가'} · {storageStatus?.writable ? '쓰기 가능' : '쓰기 불가'} · 재배포 유지 {storageStatus?.persistentVerified ? '검증됨' : '미검증'}</span>
        <span className="rounded-full bg-surface px-3 py-2">기존 OCR {inventory.totalOcr}건 · 이미지 특징점 {inventory.totalOrb}건</span>
        <span className="rounded-full bg-surface px-3 py-2">신규 성공 {activeRecords.filter((item) => item.status === 'SUCCESS').length}건 · 실패 {activeRecords.filter((item) => item.status === 'FAILURE').length}건</span>
        <span className="rounded-full bg-surface px-3 py-2">중복 제외 {activeRecords.filter((item) => item.duplicateOf).length}건 · 안전한 이미지 없음 {activeRecords.filter((item) => !item.imageStored && !item.duplicateOf).length}건</span>
      </div>
      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(290px,360px)_1fr]">
        <section className="rounded-2xl border border-line bg-surface p-4" aria-label="시설 목록">
          <div className="flex gap-2"><select aria-label="층 필터" value={floor} onChange={(event) => setFloor(event.target.value)}
            className="rounded-lg border border-line bg-surface px-2 py-2 text-sm">
            <option value="ALL">전체 층</option>{['1F', '2F', '3F', '4F'].map((item) => <option key={item} value={item}>{item}</option>)}
          </select><input aria-label="편의시설 검색" placeholder="시설명 또는 ID 검색" value={query}
            onChange={(event) => setQuery(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-line px-3 py-2 text-sm" /></div>
          <button type="button" onClick={() => { setSelected({ kind: 'unclassified' }); setDataFilter('ALL'); }}
            className={`mt-4 flex w-full justify-between rounded-xl p-3 text-left text-sm ${selected.kind === 'unclassified' ? 'bg-blue-100' : 'bg-bg'}`}>
            <strong>미분류 자료</strong><span>{inventory.unclassified.length + unclassified.length}건</span>
          </button>
          <div className="mt-2 max-h-[55vh] overflow-y-auto">
            {filtered.map((facility) => {
              const count = facility.samples.length + (collectedByFacility.get(facility.id)?.length ?? 0);
              return <button key={facility.id} type="button" onClick={() => { setSelected({ kind: 'facility', id: facility.id }); setDataFilter('ALL'); }}
                className={`flex w-full items-center justify-between gap-2 border-b border-line p-3 text-left text-sm ${selected.kind === 'facility' && selected.id === facility.id ? 'bg-blue-100' : ''}`}>
                <span><strong className="block">{facility.name}</strong><small className="text-ink-sub">{facility.floor} · ID {facility.id}</small></span>
                <span className={`shrink-0 rounded-full px-2 py-1 text-xs ${count ? 'bg-mint-100 text-ink' : 'bg-bg text-ink-sub'}`}>
                  {count ? `${count}건` : '미수집'}</span>
              </button>;
            })}
          </div>
        </section>
        <section className="min-w-0 rounded-2xl border border-line bg-surface p-4 md:p-5" aria-label="수집 자료 상세">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-4">
            <div><h2 className="text-xl font-bold">{detailFacility?.name ?? '미분류 자료'}</h2>
              <p className="mt-1 text-sm text-ink-sub">{detailFacility ? `${detailFacility.floor} · 시설 ID ${detailFacility.id}` : '시설 위치가 검증되지 않았거나 아직 지정되지 않은 자료'}</p></div>
            <span className="rounded-full bg-bg px-3 py-1 text-xs text-ink-sub">기존 {detailLegacy.length}건 · 신규 {detailRecords.length}건</span>
          </div>
          <div className="mt-4 flex flex-wrap gap-2" aria-label="자료 유형 필터">
            {[
              ['ALL', '전체'], ['OCR_SUCCESS', 'OCR 성공'], ['OCR_FAILURE', 'OCR 실패'],
              ['ORB_SUCCESS', 'ORB 성공'], ['ORB_FAILURE', 'ORB 실패'],
            ].map(([value, label]) => <button key={value} type="button" onClick={() => setDataFilter(value)}
              className={`rounded-full px-3 py-1.5 text-xs ${dataFilter === value ? 'bg-brand text-on-color' : 'bg-bg text-ink-sub'}`}>
              {label} {value === 'ALL' ? detailRecords.length + detailLegacy.length
                : detailRecords.filter((record) => `${record.engine ?? 'OCR'}_${record.status}` === value).length}
            </button>)}
          </div>
          {detailRecords.length === 0 && detailLegacy.length === 0 && <p className="py-16 text-center text-sm text-ink-sub">수집된 자료가 없습니다.</p>}
          {shownRecords.length === 0 && shownLegacy.length === 0 && detailRecords.length + detailLegacy.length > 0
            && <p className="py-12 text-center text-sm text-ink-sub">선택한 유형의 수집 자료가 없습니다.</p>}
          <div className="mt-4 grid gap-3 xl:grid-cols-2">
            {shownRecords.map((record) => <article key={record.id} className="min-w-0 rounded-xl border border-line p-3">
              <div className="flex gap-3">
                {(record.imageRefId ?? (record.imageStored ? record.id : null)) ? <button type="button" onClick={() => setActiveImage(`/api/admin/recognition/${record.id}/image`)} aria-label="이미지 확대"
                  className="shrink-0"><img src={`/api/admin/recognition/${record.id}/image`} alt="마스킹된 수집 이미지" className="h-24 w-24 rounded-lg object-cover" /></button>
                  : <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-lg bg-bg p-2 text-center text-xs text-ink-sub">안전한 이미지 없음</div>}
                <div className="min-w-0 text-xs"><strong className="block">{record.engine ?? 'OCR'} · {statusLabel[record.status]} · {reviewLabel[record.reviewStatus]}</strong>
                  <p className="mt-1 text-ink-sub">{new Date(record.createdAt).toLocaleString('ko-KR')}</p>
                  <p className="mt-1 text-ink-sub">후보 ID: {record.candidateIds.join(', ') || '없음'}</p>
                  <p className="mt-1 text-ink-sub">{record.engine === 'ORB' ? `ORB 결과: ${record.orbStatus ?? '없음'} · ${record.orbElapsedMs ?? '?'}ms` : `OCR 신뢰도: ${record.confidence === null ? '없음' : record.confidence} · 서버 ${record.ocrUpstreamMs ?? '?'}ms`}</p>
                  {record.duplicateOf && <p className="mt-1 text-ink-sub">이미지 공유 · 중복 저장 안 함</p>}
                </div>
              </div>
              <details className="mt-3 text-xs"><summary className="cursor-pointer font-semibold">인식 원문 및 실패 정보</summary>
                <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-bg p-2 whitespace-pre-wrap">{record.recognizedText || record.error || '텍스트 없음'}</pre></details>
              <div className="mt-3 flex flex-wrap gap-2"><select aria-label="시설 재지정" value={assignments[record.id] ?? (record.facilityId === null ? '' : String(record.facilityId))}
                onChange={(event) => setAssignments((current) => ({ ...current, [record.id]: event.target.value }))}
                className="max-w-full flex-1 rounded-lg border border-line px-2 py-2 text-xs"><option value="">미분류</option>
                {facilities.map((facility) => <option key={facility.id} value={facility.id}>{facility.floor} · {facility.name} (ID {facility.id})</option>)}</select>
                <button type="button" disabled={saving === record.id} onClick={() => review(record, 'APPROVED')}
                  className="rounded-lg bg-brand px-3 py-2 text-xs font-bold text-on-color">승인</button>
                <button type="button" disabled={saving === record.id} onClick={() => review(record, 'REJECTED')}
                  className="rounded-lg border border-line px-3 py-2 text-xs">제외</button></div>
            </article>)}
            {shownLegacy.map((sample) => <article key={sample.sha256} className="min-w-0 rounded-xl border border-line p-3">
              <div className="flex gap-3">{archiveAvailable ? <button type="button" onClick={() => setActiveImage(`/api/admin/recognition/legacy-image/${sample.sha256}`)}
                aria-label="기존 이미지 확대" className="shrink-0"><img src={`/api/admin/recognition/legacy-image/${sample.sha256}`}
                  alt="기존 수집 사진" className="h-24 w-24 rounded-lg object-cover" /></button>
                : <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-lg bg-bg text-xs text-ink-sub">원본 ZIP 없음</div>}
                <div className="min-w-0 text-xs"><strong>{sample.type} · 기존 자료</strong><p className="mt-1 text-ink-sub">시설 미검증</p>
                  <p className="mt-1 break-all text-ink-sub">{sample.file}</p>
                  <p className="mt-1 text-ink-sub">OCR 신뢰도: {sample.confidence ?? '없음'}</p></div></div>
              <details className="mt-3 text-xs"><summary className="cursor-pointer font-semibold">OCR 원문</summary>
                <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-bg p-2 whitespace-pre-wrap">{sample.text ?? 'OCR 자료 없음'}</pre></details>
            </article>)}
          </div>
          {error && <p role="alert" className="mt-4 text-sm text-red-600">{error}</p>}
        </section>
      </div>
    </div>
    {activeImage && <div role="dialog" aria-modal="true" aria-label="수집 이미지 확대" className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4">
      <button type="button" aria-label="확대 이미지 바깥쪽 닫기" onClick={() => setActiveImage(null)} className="absolute inset-0" />
      <button type="button" aria-label="닫기" onClick={() => setActiveImage(null)} className="absolute top-4 right-4 z-10 rounded-lg bg-white px-3 py-2 text-black">닫기</button>
      <img src={activeImage} alt="수집 이미지 확대" className="relative z-10 max-h-full max-w-full object-contain" /></div>}
  </main>;
}
