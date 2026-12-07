// Gemeinsame Bausteine für Filter in Abfrageparametern (Übersicht, Auswertung).
import { z } from 'zod';
import { darstellbaresDatum } from './bericht-eingabe.js';

/** UUID, kleingeschrieben: PostgreSQL liefert UUIDs klein. */
export const filterId = (meldung: string) =>
  z.uuid({ error: meldung }).transform((v) => v.toLowerCase());

export const filterDatum = (meldung: string) =>
  z.iso.date({ error: meldung }).refine(darstellbaresDatum, meldung);

export const zeitraum = {
  von: filterDatum('Von: Datum ist ungültig').optional(),
  bis: filterDatum('Bis: Datum ist ungültig').optional(),
};

/** Für .refine am ganzen Filter. */
export const zeitraumGeordnet: [
  (f: { von?: string; bis?: string }) => boolean,
  { path: string[]; message: string },
] = [
  (f) => !f.von || !f.bis || f.von <= f.bis,
  { path: ['bis'], message: 'Bis darf nicht vor Von liegen' },
];
