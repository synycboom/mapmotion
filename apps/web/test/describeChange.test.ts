import { describe, expect, it } from 'vitest';
import { describeChange } from '../lib/director';

describe('describeChange', () => {
  it('reads a trip as stops and ways of travelling', () => {
    const lines = describeChange({
      kind: 'trip',
      trip: {
        stops: [
          { name: 'Tokyo', lng: 139.69, lat: 35.69 },
          { name: 'Kyoto', lng: 135.77, lat: 35.01 },
        ] as never,
        legModes: ['train'],
      },
    });
    expect(lines[0]).toBe('New trip with 2 stops: Tokyo, train to Kyoto');
  });

  it('names only the settings that change, with the style label', () => {
    const lines = describeChange({ kind: 'look', look: { styleId: 'paper', format: '9x16', orbit: 0 } }, () => 'Paper');
    expect(lines).toEqual(['Map style: Paper', 'Frame: 9:16 vertical', 'No turn at each stop']);
  });

  it('says when a title line is removed', () => {
    expect(describeChange({ kind: 'titles', titles: { title: 'Japan', subtitle: '' } })).toEqual([
      'Title: “Japan”',
      'Remove the subtitle',
    ]);
  });
});
