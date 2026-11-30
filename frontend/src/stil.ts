import type { CSSProperties } from 'react';
import { control } from './common';

// NF-4: mindestens 48 × 48 px. Felder über die volle Breite des Smartphones.
export const knopf: CSSProperties = {
  ...control,
  minWidth: 48,
  padding: '0 16px',
};
export const feld: CSSProperties = {
  ...control,
  width: '100%',
  boxSizing: 'border-box',
};
export const reihe: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
};
export const karte: CSSProperties = {
  border: '1px solid #767676',
  borderRadius: 8,
  padding: 12,
  margin: '12px 0',
};
/** Link als Bedienelement. */
export const verweis: CSSProperties = {
  ...feld,
  display: 'block',
  padding: 12,
  border: '1px solid #767676',
  borderRadius: 8,
  color: '#1a4f8b',
};
