// Eingaben zum Tagesbericht (F-05, F-16): Form und Wertebereiche, mit deutschen
// Meldungen. Ob ein Verweis wählbar ist, prüft bericht.ts gegen die Datenbank.
import { z } from 'zod';
import { behinderungArt } from './schema.js';

export const MAX_ZEILEN = 100;

// Kleinschreibung: PostgreSQL liefert UUIDs klein, Vergleiche sind sonst falsch.
const id = (meldung: string) =>
  z.uuid({ error: meldung }).transform((v) => v.toLowerCase());

/** Vom Client vergebene ID (Abschnitt 6), nur UUIDv7. */
export const neueId = z
  .uuid({ version: 'v7', error: 'ID ist keine gültige UUIDv7' })
  .transform((v) => v.toLowerCase());

// PostgreSQL lehnt NUL in text ab und halbe Ersatzzeichen (\p{Cs}) in jsonb.
const darstellbar = (v: string) => !/[\0\p{Cs}]/u.test(v);
const text = (meldung: string, max: number) =>
  z
    .string({ error: meldung })
    .trim()
    .min(1, meldung)
    .max(max, `Höchstens ${max} Zeichen`)
    .refine(darstellbar, 'Ungültiges Zeichen');

const freitext = (name: string, max: number) =>
  z
    .string({ error: `${name} ist kein Text` })
    .trim()
    .max(max, `${name}: höchstens ${max} Zeichen`)
    .refine(darstellbar, `${name}: ungültiges Zeichen`)
    .nullish()
    .transform((v) => v || null);

// Sonst rundete die Datenbank stillschweigend (24,004 auf 24).
const stellen = (n: number) => (v: number) => Number(v.toFixed(n)) === v;

const stunden = (name: string) => {
  const bereich = `${name} müssen größer als 0 und höchstens 24 sein`;
  return z
    .number({ error: `${name} als Zahl angeben` })
    .gt(0, bereich)
    .max(24, bereich)
    .refine(stellen(2), `${name}: höchstens 2 Nachkommastellen`);
};

const stundenZeile = z.object({
  id: neueId,
  mitarbeiterId: id('Mitarbeiter auswählen'),
  taetigkeit: text('Tätigkeit angeben', 200),
  stunden: stunden('Stunden'),
  zuschlagArt: freitext('Zuschlag', 100),
});

const geraetZeile = z.object({
  id: neueId,
  geraetId: id('Gerät auswählen'),
  stunden: stunden('Stunden'),
});

const materialZeile = z.object({
  id: neueId,
  bezeichnung: text('Bezeichnung angeben', 200),
  menge: z
    .number({ error: 'Menge als Zahl angeben' })
    .min(0, 'Menge darf nicht negativ sein')
    .max(999_999_999, 'Menge ist zu groß')
    .refine(stellen(3), 'Menge: höchstens 3 Nachkommastellen'),
  einheit: text('Einheit angeben', 20),
});

const PERSONEN = 'Betroffene Personen: ganze Zahl ab 1 angeben';
const behinderungZeile = z.object({
  id: neueId,
  art: z.enum(behinderungArt.enumValues, {
    error: 'Art der Behinderung auswählen',
  }),
  ausfallstunden: stunden('Ausfallstunden'),
  betroffenePersonen: z
    .int({ error: PERSONEN })
    .min(1, PERSONEN)
    .max(9999, 'Betroffene Personen: höchstens 9999'),
  beschreibung: text('Beschreibung angeben', 500),
});

const zeilen = <T extends z.ZodType>(zeile: T) =>
  z
    .array(zeile, { error: 'Zeilen als Liste angeben' })
    .max(MAX_ZEILEN, `Höchstens ${MAX_ZEILEN} Zeilen`)
    .default([]);

// Außerhalb liegen nur Tippfehler; PostgreSQL kennt z. B. kein Jahr 0.
export const darstellbaresDatum = (v: string) =>
  v >= '2000-01-01' && v <= '2100-12-31';

const DATUM = 'Datum angeben';
const TEMPERATUR = 'Temperatur zwischen -60 und 60 angeben';

export const berichtBody = z
  .object(
    {
      projektId: id('Projekt auswählen'),
      berichtsdatum: z.iso
        .date({ error: DATUM })
        .refine(darstellbaresDatum, DATUM),
      wetterText: freitext('Wetter', 200),
      temperaturC: z
        .number({ error: TEMPERATUR })
        .min(-60, TEMPERATUR)
        .max(60, TEMPERATUR)
        .refine(stellen(1), 'Temperatur: höchstens 1 Nachkommastelle')
        .nullish()
        .transform((v) => v ?? null),
      bemerkung: freitext('Bemerkung', 5000),
      vorkommnisse: freitext('Vorkommnisse', 5000),
      stunden: zeilen(stundenZeile),
      geraete: zeilen(geraetZeile),
      material: zeilen(materialZeile),
      behinderungen: zeilen(behinderungZeile),
      // Ausdrücklich entfernte Zeilen. Weglassen entfernt nichts.
      entfernt: z
        .array(id('Entfernte Zeile: ungültige ID'), {
          error: 'Entfernte Zeilen als Liste angeben',
        })
        .max(4 * MAX_ZEILEN, 'Zu viele entfernte Zeilen')
        .default([]),
    },
    { error: 'Bericht angeben' },
  )
  .superRefine((b, ctx) => {
    const gesehen = new Set(b.entfernt);
    for (const art of zeilenArten) {
      b[art].forEach((zeile, i) => {
        if (gesehen.has(zeile.id)) {
          ctx.addIssue({
            code: 'custom',
            path: [art, i, 'id'],
            message: 'Zeile ist doppelt',
          });
        }
        gesehen.add(zeile.id);
      });
    }
  });

export type BerichtEingabe = z.output<typeof berichtBody>;

export const zeilenArten = [
  'stunden',
  'geraete',
  'material',
  'behinderungen',
] as const;
export type ZeilenArt = (typeof zeilenArten)[number];

const zeilenName: Record<ZeilenArt, string> = {
  stunden: 'Stundenzeile',
  geraete: 'Gerätezeile',
  material: 'Materialzeile',
  behinderungen: 'Behinderung',
};

export interface Feldfehler {
  /** z. B. stunden.1.taetigkeit */
  pfad: string;
  meldung: string;
}

/** Meldung mit Zeilennummer, wie der Nutzer sie zählt (ab 1). */
export function zeilenFehler(
  art: ZeilenArt,
  index: number,
  feld: string,
  meldung: string,
): Feldfehler {
  return {
    pfad: `${art}.${index}.${feld}`,
    meldung: `${zeilenName[art]} ${index + 1}: ${meldung}`,
  };
}

export function eingabeFehler(error: z.ZodError): Feldfehler[] {
  return error.issues.map(({ path, message }) => {
    const [art, index, feld] = path;
    if (typeof index === 'number' && art !== 'entfernt') {
      return zeilenFehler(art as ZeilenArt, index, String(feld ?? ''), message);
    }
    return { pfad: path.join('.'), meldung: message };
  });
}
