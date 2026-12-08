import station from '@/data/station/station3f.generated.json';
import ocrCache from '../../../public/landmarks/ocr-cache.json';
import orbIndex from '../../../public/landmarks/orb-index.json';

type ImageRecord = (typeof orbIndex.images)[number];
type OcrRecord = (typeof ocrCache)[keyof typeof ocrCache];

export interface RecognitionSample {
  sha256: string;
  file: string;
  type: 'OCR+ORB' | 'ORB';
  text: string | null;
  confidence: number | null;
  verificationStatus: string;
  imageAvailable: boolean;
}

export interface FacilityInventory {
  id: number;
  name: string;
  floor: string;
  ocrCount: number;
  orbCount: number;
  samples: RecognitionSample[];
}

const ocrByHash = ocrCache as Record<string, OcrRecord>;
const images: ImageRecord[] = orbIndex.images;

export function buildRecognitionInventory() {
  const facilities: FacilityInventory[] = station.places.map((place) => ({
    id: place.id,
    name: place.name,
    floor: place.floor,
    ocrCount: 0,
    orbCount: 0,
    samples: [],
  }));
  const byId = new Map(facilities.map((facility) => [facility.id, facility]));
  const unclassified: RecognitionSample[] = [];
  images.forEach((entry) => {
    const ocr = ocrByHash[entry.sha256];
    const sample: RecognitionSample = {
      sha256: entry.sha256,
      file: entry.files[0] ?? '',
      type: ocr ? 'OCR+ORB' : 'ORB',
      text: ocr?.text ?? null,
      confidence: ocr?.confidence ?? null,
      verificationStatus: entry.verificationStatus,
      imageAvailable: Boolean(entry.files[0]),
    };
    const id = /^facility:(\d+)$/.exec(entry.landmarkId ?? '')?.[1];
    const facility = id && entry.verificationStatus === 'VERIFIED' ? byId.get(Number(id)) : undefined;
    if (facility) {
      facility.samples.push(sample);
      facility.orbCount += 1;
      if (ocr) facility.ocrCount += 1;
    } else unclassified.push(sample);
  });
  return {
    facilities,
    unclassified,
    totalOcr: Object.keys(ocrCache).length,
    totalOrb: images.length,
    unmappedOcr: unclassified.filter((sample) => sample.text !== null).length,
    duplicateGroups: 0,
  };
}
