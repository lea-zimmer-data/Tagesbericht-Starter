import type { CSSProperties } from 'react';
import { control } from './common';

// Einzige Quelle für Farben, Abstände und Bausteine der Oberfläche (F-17).
// Jedes Paar aus Text- und Hintergrundfarbe erreicht Kontrast AA (mindestens
// 4,5 : 1); stil.test.ts rechnet das nach.
export const farbe = {
  text: '#1f2933',
  leise: '#52606d', // Beschriftungen und Nebenangaben
  akzent: '#1a4f8b', // Links und Balken
  fehler: '#a30000',
  erfolg: '#1e6b34',
  rand: '#767676',
  seite: '#f3f5f8', // Seitenhintergrund
  flaeche: '#ffffff', // Karten, Felder
  hinweis: '#fff4ce', // Hinweiskästen
} as const;

/** Textfarbe auf Hintergrund, wie sie in der Oberfläche vorkommen. */
export const farbpaare: [keyof typeof farbe, keyof typeof farbe][] = [
  ['text', 'seite'],
  ['text', 'flaeche'],
  ['text', 'hinweis'],
  ['leise', 'seite'],
  ['leise', 'flaeche'],
  ['akzent', 'seite'],
  ['akzent', 'flaeche'],
  ['fehler', 'seite'],
  ['fehler', 'flaeche'],
  ['erfolg', 'seite'],
  ['erfolg', 'flaeche'],
  ['flaeche', 'akzent'], // Schrift auf gewählten Schaltflächen
];

export const abstand = { klein: 8, mittel: 12, gross: 24 } as const;

// NF-4: mindestens 48 × 48 px. Felder über die volle Breite des Smartphones.
export const knopf: CSSProperties = {
  ...control,
  minWidth: 48,
  padding: '0 16px',
  color: farbe.text,
  background: farbe.flaeche,
  border: `1px solid ${farbe.rand}`,
  borderRadius: 8,
};
export const feld: CSSProperties = {
  ...control,
  width: '100%',
  boxSizing: 'border-box',
  color: farbe.text,
  background: farbe.flaeche,
  border: `1px solid ${farbe.rand}`,
  borderRadius: 6,
  padding: '0 8px',
};
export const reihe: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: abstand.klein,
};
export const karte: CSSProperties = {
  background: farbe.flaeche,
  border: `1px solid ${farbe.rand}`,
  borderRadius: 8,
  padding: abstand.mittel,
  margin: `${abstand.mittel}px 0`,
};
/** Link als Bedienelement. */
export const verweis: CSSProperties = {
  ...feld,
  display: 'block',
  padding: abstand.mittel,
  borderRadius: 8,
  color: farbe.akzent,
  textDecoration: 'none',
};
/** Beschriftung vor einem Wert. */
export const beschriftung: CSSProperties = { color: farbe.leise };
export const fehlertext: CSSProperties = {
  color: farbe.fehler,
  fontWeight: 'bold',
  whiteSpace: 'pre-line',
};
export const hinweiskasten: CSSProperties = {
  ...karte,
  background: farbe.hinweis,
};

/** Kontrastverhältnis nach WCAG 2.1 für zwei Farben in #rrggbb. */
export function kontrast(vorne: string, hinten: string): number {
  const helligkeit = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [hell, dunkel] = [helligkeit(vorne), helligkeit(hinten)].sort(
    (x, y) => y - x,
  );
  return (hell! + 0.05) / (dunkel! + 0.05);
}
