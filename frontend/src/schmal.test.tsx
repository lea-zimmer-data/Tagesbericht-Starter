// F-17: Bei 360 px Breite nichts abgeschnitten, kein seitliches Scrollen.
// Ohne Browser im Test: geprüft wird, was eine Seite breiter als 360 px machen
// könnte. Die Sichtprüfung steht im README (Klickanleitung).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { seiten } from './test-seiten';

// 360 px abzüglich 16 px Seitenrand links und rechts.
const NUTZBAR = 328;

describe.each(Object.entries(seiten))('%s bei 360 px', (_, html) => {
  it('hat keine feste Breite über die nutzbare Breite', () => {
    // max-width begrenzt nur und zählt deshalb nicht.
    const breiten = [
      ...html.matchAll(/(?<![-\w])(?:min-)?width:\s*(\d+(?:\.\d+)?)px/g),
    ].map((m) => Number(m[1]));
    expect(breiten.filter((b) => b > NUTZBAR)).toEqual([]);
    expect(html).not.toMatch(/<(img|iframe|pre)\b/);
  });

  it('erzwingt keine einzeilige Darstellung', () => {
    expect(html).not.toMatch(/white-space:\s*nowrap/);
  });

  it('Eingabefelder passen sich der Breite an', () => {
    for (const f of html.match(/<(input|select|textarea)\b[^>]*>/g) ?? []) {
      expect(f, f).toMatch(/(?<![-\w])width:100%|max-width:100%/);
    }
  });

  it('Grafiken skalieren mit der Breite', () => {
    for (const svg of html.match(/<svg\b[^>]*>/g) ?? []) {
      expect(svg).toContain('width="100%"');
    }
  });

  it('Tabellen haben höchstens vier Spalten', () => {
    for (const zeile of html.match(/<tr\b.*?<\/tr>/g) ?? []) {
      expect((zeile.match(/<t[hd]\b/g) ?? []).length).toBeLessThanOrEqual(4);
    }
  });
});

it('lange Wörter brechen um (basis.css)', () => {
  const css = readFileSync(new URL('./basis.css', import.meta.url), 'utf8');
  expect(css).toMatch(/overflow-wrap:\s*anywhere/);
  expect(css).toMatch(/box-sizing:\s*border-box/);
});
