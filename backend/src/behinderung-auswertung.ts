// Behinderungsübersicht (F-16): Zeilen und Summen je Art über freigegebene
// Berichte. Wer was sieht, entscheidet allein die RLS: Bauleitung die
// Organisation, Mitarbeiter nur eigene Berichte.
import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from './db.js';
import { filterId, zeitraum, zeitraumGeordnet } from './filter-bausteine.js';
import { behinderungArt } from './schema.js';

/** Doppelte Parameter kommen als Liste an und scheitern hier. */
export const auswertungFilter = z
  .object({
    projektId: filterId('Projekt ist ungültig').optional(),
    ...zeitraum,
    art: z
      .enum(behinderungArt.enumValues, { error: 'Art ist ungültig' })
      .optional(),
  })
  .refine(...zeitraumGeordnet);

export type AuswertungFilter = z.output<typeof auswertungFilter>;
type Art = (typeof behinderungArt.enumValues)[number];

export interface Summe {
  anzahl: number;
  ausfallstunden: number;
  personenstunden: number;
}

export interface Auswertung {
  zeilen: {
    id: string;
    berichtId: string;
    berichtsdatum: string;
    projekt: { nummer: string; name: string; archiviert: boolean };
    art: Art;
    ausfallstunden: number;
    betroffenePersonen: number;
    personenstunden: number;
    beschreibung: string;
  }[];
  summen: { jeArt: (Summe & { art: Art })[]; gesamt: Summe };
}

/**
 * Eine einzige Anweisung: Zeilen und Summen stammen aus derselben Menge und
 * demselben Schnappschuss. Ein gleichzeitig freigegebener Bericht kann nicht
 * nur in einem von beiden auftauchen. Personen werden nicht summiert, nur
 * Personenstunden (Dauer × Personen).
 */
export async function ladeAuswertung(
  tx: Tx,
  { projektId, von, bis, art }: AuswertungFilter,
): Promise<Auswertung> {
  const bedingungen: SQL[] = [sql`t.status = 'freigegeben'`];
  if (projektId) bedingungen.push(sql`t.projekt_id = ${projektId}`);
  if (von) bedingungen.push(sql`t.berichtsdatum >= ${von}::date`);
  if (bis) bedingungen.push(sql`t.berichtsdatum <= ${bis}::date`);
  if (art) bedingungen.push(sql`b.art = ${art}::behinderung_art`);

  const [row] = await tx.execute<{
    zeilen: Auswertung['zeilen'];
    summen: (Summe & { art: Art | null })[];
  }>(sql`
    with menge as (
      select b.id, b.tagesbericht_id, t.berichtsdatum, p.nummer, p.name,
             p.status = 'archiviert' as archiviert, b.art, b.ausfallstunden,
             b.betroffene_personen, b.beschreibung,
             b.ausfallstunden * b.betroffene_personen as personenstunden
      -- Die Sicht lässt entfernte Zeilen weg (R-5.5).
      from bericht_behinderung_aktiv b
      join tagesbericht t on t.org_id = b.org_id and t.id = b.tagesbericht_id
      join projekt p on p.org_id = t.org_id and p.id = t.projekt_id
      where ${sql.join(bedingungen, sql` and `)}
    ),
    summen as (
      -- ROLLUP: je Art und eine Zeile ohne Art für alles. Auch ohne Treffer
      -- gibt es diese eine Zeile.
      select art, count(*)::int as anzahl,
             coalesce(sum(ausfallstunden), 0) as ausfallstunden,
             coalesce(sum(personenstunden), 0) as personenstunden
      from menge group by rollup (art)
    )
    select
      coalesce((
        select json_agg(json_build_object(
          'id', id, 'berichtId', tagesbericht_id,
          'berichtsdatum', berichtsdatum,
          'projekt', json_build_object('nummer', nummer, 'name', name,
                                       'archiviert', archiviert),
          'art', art, 'ausfallstunden', ausfallstunden,
          'betroffenePersonen', betroffene_personen,
          'personenstunden', personenstunden, 'beschreibung', beschreibung)
          order by berichtsdatum, nummer, id)
        from menge), '[]') as zeilen,
      (select json_agg(json_build_object(
          'art', art, 'anzahl', anzahl, 'ausfallstunden', ausfallstunden,
          'personenstunden', personenstunden)
          order by art nulls last)
        from summen) as summen`);

  const alle = row!.summen;
  const gesamt = alle.find((s) => s.art === null)!;
  return {
    zeilen: row!.zeilen,
    summen: {
      jeArt: alle.filter((s): s is Summe & { art: Art } => s.art !== null),
      gesamt: {
        anzahl: gesamt.anzahl,
        ausfallstunden: gesamt.ausfallstunden,
        personenstunden: gesamt.personenstunden,
      },
    },
  };
}
