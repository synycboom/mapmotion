import { describe, expect, it } from 'vitest';
import { alphaOf, formatColor, hsvaToRgba, normalizeColor, opaqueHex, parseColor, rgbaToHsva, withAlpha } from '../lib/color';
import { decodeExtras, encodeExtras } from '../lib/extras';
import { DEFAULT_PIN } from '@mapmotion/engine';

describe('colours with opacity', () => {
  it('reads every accepted form', () => {
    expect(parseColor('#f80')).toEqual({ r: 255, g: 136, b: 0, a: 1 });
    expect(parseColor('#ff880080')!.a).toBeCloseTo(128 / 255);
    expect(parseColor('rgba(10, 20, 30, 0.5)')).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
    expect(parseColor('rgb(10 20 30 / 25%)')).toEqual({ r: 10, g: 20, b: 30, a: 0.25 });
    expect(parseColor('nope')).toBeNull();
  });
  it('stores opaque colours as plain hex so old projects are unchanged', () => {
    expect(formatColor({ r: 232, g: 89, b: 12, a: 1 })).toBe('#e8590c');
    expect(formatColor({ r: 232, g: 89, b: 12, a: 0.5 })).toBe('#e8590c80');
    expect(normalizeColor('RGBA(232,89,12,1)', '#000')).toBe('#e8590c');
    expect(normalizeColor('garbage', '#123456')).toBe('#123456');
  });
  it('splits and joins alpha', () => {
    expect(opaqueHex('#e8590c80')).toBe('#e8590c');
    expect(alphaOf('#e8590c80')).toBeCloseTo(0.502, 2);
    expect(withAlpha('#e8590c', 0.25)).toBe('#e8590c40');
  });
  it('round-trips through HSV', () => {
    for (const hex of ['#e8590c', '#1971c2', '#2f9e44', '#ffffff', '#000000', '#9c36b5cc']) {
      expect(formatColor(hsvaToRgba(rgbaToHsva(parseColor(hex)!)))).toBe(hex);
    }
  });
});

describe('share-link extras', () => {
  const defaults = { pin: DEFAULT_PIN, routeColor: '#e8590c' };
  it('adds nothing for a plain trip', () => {
    expect(encodeExtras({ routeColor: '#e8590c', pin: DEFAULT_PIN }, defaults)).toBeNull();
  });
  it('round-trips colours, titles, regions and notes', () => {
    const x = encodeExtras(
      {
        routeColor: '#1971c299',
        titleColor: '#ffd43b',
        titleScrim: '#ffffff40',
        pin: { ...DEFAULT_PIN, color: '#e0313180', imageUrl: 'data:image/png;base64,AAAA' },
        title: 'Japan · 日本',
        subtitle: 'Two weeks',
        outro: true,
        regions: [{ selection: ['JPN'], fillColor: '#2f9e44', fillOpacity: 0.4, enterAt: 0.1 }],
        annotations: [{ kind: 'box', coordinates: [[139.123456789, 35.987654321], [140, 36]], color: '#ffffff80', text: '', imageUrl: 'data:x', fontSize: 28, sizePx: 120, widthPx: 3, fillOpacity: 0.2, dashed: true, enterAt: 0, exitAt: null }],
      },
      defaults,
    )!;
    expect(x).toMatch(/^[A-Za-z0-9_-]+$/);
    const back = decodeExtras(x, { pin: DEFAULT_PIN });
    expect(back.routeColor).toBe('#1971c299');
    expect(back.titleColor).toBe('#ffd43b');
    expect(back.titleScrim).toBe('#ffffff40');
    expect(back.pin?.color).toBe('#e0313180');
    expect(back.pin?.imageUrl).toBeUndefined(); // data URLs never go in a link
    expect(back.title).toBe('Japan · 日本');
    expect(back.outro).toBe(true);
    expect(back.regions?.[0]).toMatchObject({ selection: ['JPN'], fillOpacity: 0.4 });
    expect(back.annotations?.[0]).toMatchObject({ kind: 'box', color: '#ffffff80', dashed: true, imageUrl: '' });
    expect(back.annotations?.[0]!.coordinates[0]).toEqual([139.12346, 35.98765]);
  });
  it('survives a damaged link', () => {
    expect(decodeExtras('!!!', { pin: DEFAULT_PIN })).toEqual({});
    expect(decodeExtras(null, { pin: DEFAULT_PIN })).toEqual({});
  });
});
