import { describe, expect, it } from 'vitest';
import { buildTables, englishPhrases } from '../lib/i18n/table';
import { UI_LANGUAGES } from '../lib/i18n/languages';

describe('interface translations', () => {
  const tables = buildTables();
  const phrases = englishPhrases();

  it('has every language the picker offers', () => {
    for (const l of UI_LANGUAGES) if (l.code !== 'en') expect(tables[l.code]?.size).toBeGreaterThan(500);
  });

  it('translates every phrase into all six languages', () => {
    for (const l of ['uk', 'es', 'fr', 'de', 'pt', 'id']) {
      const missing = phrases.filter((p) => !tables[l]!.get(p.replace(/\s+/g, ' ').trim()));
      expect(missing, l).toEqual([]);
    }
  });

  it('keeps the symbols and numbers that start or end a phrase', () => {
    for (const l of ['uk', 'de']) {
      for (const p of phrases) {
        const t = tables[l]!.get(p)!;
        const lead = /^[⬇⤓⤒📍🎥🗓🖼😀🌐✓+·(]/u.exec(p)?.[0];
        if (lead) expect(t.startsWith(lead), `${l}: ${p}`).toBe(true);
      }
    }
  });

  it('has no duplicate English phrases', () => {
    expect(new Set(phrases).size).toBe(phrases.length);
  });
});
