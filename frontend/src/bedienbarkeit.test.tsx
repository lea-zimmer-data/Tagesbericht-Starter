// NF-4 und F-17: Bedienelemente mindestens 48 × 48 px, Kontrast AA,
// Bedienung der Hauptwege mit der Tastatur. Ohne Browser im Test: geprüft wird
// das gerenderte HTML aller Seiten und der Quelltext.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { farbe, farbpaare, kontrast } from './stil';
import { seiten } from './test-seiten';

const erlaubt = new Set<string>(Object.values(farbe));

/** Alle Bedienelemente einer Seite (öffnende Tags). */
export function bedienelemente(html: string): string[] {
  return html.match(/<(a|button|input|select|textarea|summary)\b[^>]*>/g) ?? [];
}

describe.each(Object.entries(seiten))('%s', (_, html) => {
  it('alle Bedienelemente sind mindestens 48 × 48 px', () => {
    // Die Berichtsansicht allein hat keine; Navigation und Schließen gehören
    // zum Bereich und sind auf den anderen Seiten mitgeprüft.
    for (const e of bedienelemente(html)) {
      expect(e, e).toContain('min-height:48px');
      expect(e, e).toMatch(/min-width:48px|(?<![-\w])width:100%/);
    }
  });

  it('nutzt nur Farben aus stil.ts (deren Kontrast ist geprüft)', () => {
    const farben = new Set(
      (html.match(/#[0-9a-fA-F]{6}\b/g) ?? []).map((f) => f.toLowerCase()),
    );
    expect([...farben].filter((f) => !erlaubt.has(f))).toEqual([]);
  });

  it('jedes Eingabefeld hat eine Beschriftung', () => {
    for (const treffer of html.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
      const f = treffer[0];
      const id = f.match(/\bid="([^"]+)"/)?.[1];
      // Beschriftet über for/id, aria-label oder ein umschließendes <label>.
      const davor = html.slice(0, treffer.index);
      const umschlossen =
        davor.lastIndexOf('<label') > davor.lastIndexOf('</label>');
      const benannt =
        umschlossen ||
        /aria-label="[^"]+"/.test(f) ||
        (id !== undefined && html.includes(`for="${id}"`));
      expect(benannt, f).toBe(true);
    }
  });

  it('kein Link ohne Ziel, kein Knopf ohne Text', () => {
    for (const a of html.match(/<a\b[^>]*>/g) ?? []) {
      expect(a).toMatch(/href="[^"]+"/);
    }
    for (const knopf of html.match(/<button\b[^>]*>(.*?)<\/button>/g) ?? []) {
      const text = knopf.replace(/<[^>]+>/g, '').trim();
      expect(text || /aria-label="[^"]+"/.test(knopf), knopf).toBeTruthy();
    }
  });
});

describe('Tastatur', () => {
  const quelltexte = readdirSync(new URL('.', import.meta.url))
    .filter((d) => d.endsWith('.tsx') && !d.includes('.test.'))
    .map((d) => [d, readFileSync(new URL(d, import.meta.url), 'utf8')]);

  it.each(quelltexte)(
    '%s: Klicks nur auf Links und Knöpfen (sonst nicht per Tastatur erreichbar)',
    (_, text) => {
      const falsch = text.match(
        /<(div|span|li|p|strong|section|h[1-6]|td|tr)\b[^>]*\bonClick\b/g,
      );
      expect(falsch).toBeNull();
    },
  );

  it('der Fokus ist sichtbar (basis.css)', () => {
    const css = readFileSync(new URL('./basis.css', import.meta.url), 'utf8');
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:\s*3px solid/);
    expect(css).not.toMatch(/outline:\s*(none|0)\b/);
  });
});

it('alle Farbpaare erreichen AA (Übersicht für die Abnahme)', () => {
  for (const [vorne, hinten] of farbpaare) {
    expect(kontrast(farbe[vorne], farbe[hinten])).toBeGreaterThanOrEqual(4.5);
  }
});
