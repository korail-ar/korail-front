import { describe, expect, it } from 'vitest';

import { matchOcrReference, normalizeOcrText } from './ocrReference';

describe('precomputed OCR sign comparison', () => {
  it('normalizes Korean, English, digits, and spacing', () => {
    expect(normalizeOcrText(' 대전역 / Platform 10! ')).toBe('대전역platform10');
  });

  it('returns a matching photo as a clue but no location', () => {
    const result = matchOcrReference('승차권 발매 24시간', {
      photo: { text: '승차권 발매 24시간', normalized: '승차권발매24시간' },
    });
    expect(result).toEqual({ sha256: 'photo', score: 1 });
    expect(matchOcrReference('다른 간판', {
      photo: { text: '승차권 발매 24시간', normalized: '승차권발매24시간' },
    })).toBeNull();
  });
});
