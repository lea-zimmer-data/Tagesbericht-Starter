// Berichtsübersicht mit Filtern (F-09). Wer welche Berichte sieht, entscheidet
// allein die RLS: Mitarbeiter eigene, Bauleitung alle der Organisation.
import { and, asc, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from './db.js';
import {
  filterDatum as datum,
  filterId as id,
  zeitraum,
  zeitraumGeordnet,
} from './filter-bausteine.js';
import {
  benutzer,
  berichtBehinderungAktiv,
  berichtStatus,
  berichtStundeAktiv,
  mitarbeiter,
  projekt,
  tagesbericht,
} from './schema.js';

export const SEITE = 25;

const SEITENSCHLUESSEL = 'Seite ist ungültig';

/** Doppelte Parameter kommen als Liste an und scheitern hier. */
export const listenFilter = z
  .object({
    projektId: id('Projekt ist ungültig').optional(),
    ...zeitraum,
    mitarbeiterId: id('Mitarbeiter ist ungültig').optional(),
    status: z
      .enum(berichtStatus.enumValues, { error: 'Status ist ungültig' })
      .optional(),
    // Datum und ID des letzten Berichts der vorigen Seite.
    nach: z
      .string({ error: SEITENSCHLUESSEL })
      .transform((v, ctx) => {
        const [d, i, ...rest] = v.split('_');
        const teile = z
          .object({ datum: datum(SEITENSCHLUESSEL), id: id(SEITENSCHLUESSEL) })
          .safeParse({ datum: d, id: i });
        if (!teile.success || rest.length) {
          ctx.addIssue({ code: 'custom', message: SEITENSCHLUESSEL });
          return z.NEVER;
        }
        return teile.data;
      })
      .optional(),
  })
  .refine(...zeitraumGeordnet);

export type ListenFilter = z.output<typeof listenFilter>;

/**
 * Neueste zuerst. Weitergeblättert wird per Schlüssel statt Offset: Ein neuer
 * Bericht verschiebt keine Seite.
 */
export async function ladeListe(
  tx: Tx,
  filter: ListenFilter,
  benutzerId: string,
) {
  const { projektId, von, bis, mitarbeiterId, status, nach } = filter;
  const rows = await tx
    .select({
      id: tagesbericht.id,
      berichtsdatum: tagesbericht.berichtsdatum,
      status: tagesbericht.status,
      erfasstVonId: tagesbericht.erfasstVon,
      erfasstVon: benutzer.name,
      // Aus den Sichten: entfernte Zeilen zählen nicht. PostgreSQL rechnet
      // diese Unterabfragen erst nach LIMIT, also nur für die 25 Einträge.
      stundenSumme: sql<string>`(select coalesce(sum(${berichtStundeAktiv.stunden}), 0) from ${berichtStundeAktiv} where ${berichtStundeAktiv.tagesberichtId} = ${tagesbericht.id})`,
      behinderungen: sql<number>`(select count(*)::int from ${berichtBehinderungAktiv} where ${berichtBehinderungAktiv.tagesberichtId} = ${tagesbericht.id})`,
      projekt: {
        nummer: projekt.nummer,
        name: projekt.name,
        status: projekt.status,
      },
    })
    .from(tagesbericht)
    .innerJoin(projekt, eq(projekt.id, tagesbericht.projektId))
    .innerJoin(benutzer, eq(benutzer.id, tagesbericht.erfasstVon))
    .where(
      and(
        projektId ? eq(tagesbericht.projektId, projektId) : undefined,
        von ? gte(tagesbericht.berichtsdatum, von) : undefined,
        bis ? lte(tagesbericht.berichtsdatum, bis) : undefined,
        status ? eq(tagesbericht.status, status) : undefined,
        // Person mit mindestens einer nicht entfernten Stundenzeile. ARRAY(...)
        // statt EXISTS: PostgreSQL wertet die Unterabfrage genau einmal aus. Mit
        // EXISTS prüft es bei veralteter Statistik (etwa nach einem Import) je
        // Bericht alle Stundenzeilen, bei 5.000 Berichten über 10 Sekunden.
        mitarbeiterId
          ? sql`${tagesbericht.id} = any(array(${tx
              .select({ id: berichtStundeAktiv.tagesberichtId })
              .from(berichtStundeAktiv)
              .where(eq(berichtStundeAktiv.mitarbeiterId, mitarbeiterId))}))`
          : undefined,
        nach
          ? sql`(${tagesbericht.berichtsdatum}, ${tagesbericht.id}) < (${nach.datum}::date, ${nach.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(tagesbericht.berichtsdatum), desc(tagesbericht.id))
    .limit(SEITE + 1);

  const seite = rows.slice(0, SEITE);
  const letzter = seite.at(-1);
  return {
    berichte: seite.map(({ erfasstVonId, projekt: p, ...b }) => ({
      ...b,
      stundenSumme: Number(b.stundenSumme),
      eigener: erfasstVonId === benutzerId,
      projekt: {
        nummer: p.nummer,
        name: p.name,
        archiviert: p.status === 'archiviert',
      },
    })),
    weiter:
      rows.length > SEITE && letzter
        ? `${letzter.berichtsdatum}_${letzter.id}`
        : null,
  };
}

/**
 * Anders als ladeAuswahl auch archivierte Projekte und deaktivierte Mitarbeiter:
 * Ihre Altberichte bleiben auffindbar (F-03, F-04).
 */
export async function ladeFilterwerte(tx: Tx) {
  const projekte = await tx
    .select({
      id: projekt.id,
      nummer: projekt.nummer,
      name: projekt.name,
      status: projekt.status,
    })
    .from(projekt)
    .orderBy(asc(projekt.nummer), asc(projekt.id));
  return {
    projekte: projekte.map(({ status, ...p }) => ({
      ...p,
      archiviert: status === 'archiviert',
    })),
    mitarbeiter: await tx
      .select({
        id: mitarbeiter.id,
        name: mitarbeiter.name,
        aktiv: mitarbeiter.aktiv,
      })
      .from(mitarbeiter)
      .orderBy(asc(mitarbeiter.name), asc(mitarbeiter.id)),
  };
}
