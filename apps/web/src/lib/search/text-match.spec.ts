import { describe, expect, it } from 'vitest';
import { highlightSegments, normalizeText, queryTokens } from './text-match';

describe('normalizeText / queryTokens', () => {
  it('drops accents and case', () => {
    expect(normalizeText('Pérez ÑAHUI Güemes')).toBe('perez nahui guemes');
  });

  it('splits on punctuation and caps the number of words', () => {
    expect(queryTokens('  José-Luis,  Quispe ')).toEqual(['jose', 'luis', 'quispe']);
    expect(queryTokens('a b c d e f g h')).toHaveLength(6);
    expect(queryTokens('  ¿? ')).toEqual([]);
  });
});

describe('highlightSegments', () => {
  it('marks accent-insensitive matches on the original text', () => {
    expect(highlightSegments('Ana Lucía Pérez', 'lucia per')).toEqual([
      { text: 'Ana ', match: false },
      { text: 'Lucía', match: true },
      { text: ' ', match: false },
      { text: 'Pér', match: true },
      { text: 'ez', match: false },
    ]);
  });

  it('returns the whole text when nothing matches', () => {
    expect(highlightSegments('Ana', 'zz')).toEqual([{ text: 'Ana', match: false }]);
    expect(highlightSegments('Ana', '')).toEqual([{ text: 'Ana', match: false }]);
  });
});
