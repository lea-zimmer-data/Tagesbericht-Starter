import { describe, expect, it } from 'vitest';
import { farbe, farbpaare, kontrast } from './stil';

describe('Kontrast (NF-4, AA)', () => {
  it('rechnet wie WCAG: Schwarz auf Weiß 21, Grau #767676 auf Weiß 4,54', () => {
    expect(kontrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(kontrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  it.each(farbpaare)(
    '%s auf %s erreicht mindestens 4,5 : 1',
    (vorne, hinten) => {
      expect(kontrast(farbe[vorne], farbe[hinten])).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('Ränder heben sich mit mindestens 3 : 1 ab', () => {
    for (const hinten of ['seite', 'flaeche'] as const) {
      expect(kontrast(farbe.rand, farbe[hinten])).toBeGreaterThanOrEqual(3);
    }
  });
});
