export interface OcrReference { text: string; normalized: string }

export function normalizeOcrText(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
}

function trigrams(text: string): Set<string> {
  const result = new Set<string>();
  for (let index = 0; index < text.length - 2; index += 1) result.add(text.slice(index, index + 3));
  return result;
}

/** Compares sign content only; a matching sign is not a verified camera position. */
export function matchOcrReference(text: string, references: Record<string, OcrReference>) {
  const query = normalizeOcrText(text);
  if (query.length < 6) return null;
  const grams = trigrams(query);
  const ranked = Object.entries(references).map(([sha256, reference]) => {
    const other = trigrams(reference.normalized);
    const overlap = [...grams].filter((gram) => other.has(gram)).length;
    const score = overlap / Math.max(grams.size, other.size, 1);
    return { sha256, score };
  }).sort((a, b) => b.score - a.score);
  return ranked[0]?.score >= 0.55 ? ranked[0] : null;
}
