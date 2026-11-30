// Leistung der Berichtsübersicht (F-09): jede Filterkombination unter 500 ms bei
// 5.000 Berichten, gemessen über die API als tagesbericht_app unter RLS. Läuft
// nach allen anderen Dateien (vitest.config.ts), damit deren Last nicht mitzählt.
import { randomBytes, randomUUID } from 'node:crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp } from './app.js';
import { SESSION_COOKIE } from './auth.js';
import { parseEnv, postgresUrl } from './config.js';
import { createDb, withOrg } from './db.js';
import {
  benutzer,
  berichtStunde,
  mitarbeiter,
  organisation,
  projekt,
  tagesbericht,
  type Rolle,
} from './schema.js';
import { berichteLoeschen } from './test-bericht.js';
import { cookieMit } from './test-cookie.js';

const GRENZE_MS = 500;
const ANZAHL = 5000;
const FREMDE = 1000;
const ZEILEN = 3;
const BLOCK = 500;

const env = parseEnv(
  z.object({
    DATABASE_URL: postgresUrl('DATABASE_URL'),
    DATABASE_MIGRATION_URL: postgresUrl('DATABASE_MIGRATION_URL'),
  }),
);
const appDb = createDb(env.DATABASE_URL);
const owner = createDb(env.DATABASE_MIGRATION_URL);
// Wegwerfschlüssel nur für diesen Testlauf.
const sessionKey = randomBytes(32).toString('hex');
const app = buildApp({
  checkDb: appDb.checkDb,
  api: { db: appDb.db, sessionKey, secureCookie: true },
});

interface Org {
  orgId: string;
  bauleitung: string;
  erfasser: string[];
  projekte: string[];
  personen: string[];
  /** Person ohne Stundenzeile: Die Suche muss alles prüfen. */
  ohneTreffer: string;
}
const orgs: Org[] = [];
let a: Org;

async function anlegen(anzahl: number): Promise<Org> {
  const [org] = await owner.db
    .insert(organisation)
    .values({ name: `Leistung-Test ${randomUUID()}` })
    .returning();
  const orgId = org!.id;
  const nutzer = async (rolle: Rolle) => {
    const [row] = await withOrg(appDb.db, orgId, (tx) =>
      tx
        .insert(benutzer)
        .values({
          orgId,
          email: `${randomUUID()}@leistung.example`,
          name: rolle,
          rolle,
        })
        .returning(),
    );
    return row!.id;
  };
  const bauleitung = await nutzer('bauleitung');
  const erfasser = [
    await nutzer('mitarbeiter'),
    await nutzer('mitarbeiter'),
    await nutzer('mitarbeiter'),
  ];
  const { projekte, personen } = await withOrg(
    appDb.db,
    orgId,
    async (tx) => ({
      projekte: (
        await tx
          .insert(projekt)
          .values(
            Array.from({ length: 6 }, (_, i) => ({
              orgId,
              nummer: `${i}`,
              name: `Bau ${i}`,
            })),
          )
          .returning()
      ).map((r) => r.id),
      personen: (
        await tx
          .insert(mitarbeiter)
          .values(
            Array.from({ length: 11 }, (_, i) => ({
              orgId,
              personalnummer: `${i}`,
              name: `Person ${i}`,
            })),
          )
          .returning()
      ).map((r) => r.id),
    }),
    bauleitung,
  );
  const o: Org = {
    orgId,
    bauleitung,
    erfasser,
    projekte,
    personen: personen.slice(0, 10),
    ohneTreffer: personen[10]!,
  };
  orgs.push(o);

  // Über drei Jahre verteilt, jeder siebte Bericht bleibt Entwurf.
  const start = Date.UTC(2024, 0, 1);
  let n = 0;
  for (const [e, wer] of erfasser.entries()) {
    const ziel = Math.round((anzahl * (e + 1)) / erfasser.length);
    while (n < ziel) {
      const von = n;
      n = Math.min(n + BLOCK, ziel);
      await withOrg(
        appDb.db,
        orgId,
        async (tx) => {
          const koepfe = await tx
            .insert(tagesbericht)
            .values(
              Array.from({ length: n - von }, (_, k) => {
                const i = von + k;
                return {
                  orgId,
                  projektId: projekte[i % 6]!,
                  erfasstVon: wer,
                  berichtsdatum: new Date(start + ((i * 7) % 1095) * 86_400_000)
                    .toISOString()
                    .slice(0, 10),
                };
              }),
            )
            .returning({ id: tagesbericht.id });
          await tx.insert(berichtStunde).values(
            koepfe.flatMap(({ id }, k) =>
              Array.from({ length: ZEILEN }, (_, z) => ({
                orgId,
                tagesberichtId: id,
                mitarbeiterId: o.personen[(von + k + z * 3) % 10]!,
                taetigkeit: 'x',
                stunden: '8',
              })),
            ),
          );
          await tx
            .update(tagesbericht)
            .set({ status: 'freigegeben' })
            .where(
              inArray(
                tagesbericht.id,
                koepfe.filter((_, k) => k % 7).map((r) => r.id),
              ),
            );
        },
        wer,
      );
    }
  }
  return o;
}

// Die Migrationsrolle darf das als Eigentümerin der Tabellen.
async function statistikAktualisieren() {
  await owner.db.execute(sql`analyze tagesbericht, bericht_stunde`);
}

beforeAll(async () => {
  await app.ready();
  // Ab hier ist die Statistik veraltet, wie direkt nach einem Import.
  await statistikAktualisieren();
  a = await anlegen(ANZAHL);
  await anlegen(FREMDE);
}, 120_000);

afterAll(async () => {
  await app.close();
  for (const o of orgs) {
    await berichteLoeschen(owner.db, o.orgId, o.bauleitung);
    await withOrg(owner.db, o.orgId, (tx) =>
      tx.delete(benutzer).where(eq(benutzer.orgId, o.orgId)),
    );
    await owner.db.delete(organisation).where(eq(organisation.id, o.orgId));
  }
  await Promise.all([appDb.close(), owner.close()]);
}, 120_000);

// Die Reihenfolge zählt: erst mit veralteter, dann mit frischer Statistik.
it.each([
  ['veraltete Statistik', async () => {}],
  ['frische Statistik', statistikAktualisieren],
] as const)(
  `jede Filterkombination unter ${GRENZE_MS} ms bei ${ANZAHL} Berichten: %s`,
  async (name, vorbereiten) => {
    await vorbereiten();
    const [{ length: vorhanden }, { length: zeilen }] = await withOrg(
      appDb.db,
      a.orgId,
      async (tx) =>
        [
          await tx.select({ id: tagesbericht.id }).from(tagesbericht),
          await tx.select({ id: berichtStunde.id }).from(berichtStunde),
        ] as const,
      a.bauleitung,
    );
    expect([vorhanden, zeilen]).toEqual([ANZAHL, ANZAHL * ZEILEN]);

    const werte = {
      projektId: [undefined, a.projekte[2]],
      zeitraum: [
        {},
        { von: '2025-10-01', bis: '2025-10-31' },
        { von: '2025-01-01' },
      ],
      mitarbeiterId: [undefined, a.personen[4], a.ohneTreffer],
      status: [undefined, 'entwurf', 'freigegeben', 'storniert'],
    };
    const zeiten: { ms: number; was: string; zeilen: number }[] = [];

    for (const [rolle, id] of [
      ['bauleitung', a.bauleitung],
      ['mitarbeiter', a.erfasser[0]!],
    ] as const) {
      const cookie = await cookieMit(sessionKey, {
        benutzerId: id,
        orgId: a.orgId,
      });
      for (const projektId of werte.projektId) {
        for (const zeitraum of werte.zeitraum) {
          for (const mitarbeiterId of werte.mitarbeiterId) {
            for (const status of werte.status) {
              const query: Record<string, string> = {
                ...(zeitraum as Record<string, string>),
                ...(projektId && { projektId }),
                ...(mitarbeiterId && { mitarbeiterId }),
                ...(status && { status }),
              };
              for (const seite of [1, 2]) {
                const beginn = performance.now();
                const res = await app.inject({
                  method: 'GET',
                  url: '/api/berichte',
                  query,
                  cookies: { [SESSION_COOKIE]: cookie },
                });
                const ms = performance.now() - beginn;
                expect(res.statusCode).toBe(200);
                const { berichte, weiter } = res.json();
                zeiten.push({
                  ms: Math.round(ms * 10) / 10,
                  was: `${rolle}, Seite ${seite}: ${
                    [
                      projektId && 'Projekt',
                      zeitraum.bis ? 'Monat' : zeitraum.von && 'ab 2025',
                      mitarbeiterId &&
                        (mitarbeiterId === a.ohneTreffer
                          ? 'Mitarbeiter ohne Treffer'
                          : 'Mitarbeiter'),
                      status,
                    ]
                      .filter(Boolean)
                      .join(' + ') || 'ohne Filter'
                  }`,
                  zeilen: berichte.length,
                });
                if (!weiter) break;
                query.nach = weiter;
              }
            }
          }
        }
      }
    }

    zeiten.sort((x, y) => y.ms - x.ms);
    console.log(
      `${name}: ${zeiten.length} Aufrufe, Median ${zeiten[zeiten.length >> 1]!.ms} ms, langsamste:\n` +
        zeiten
          .slice(0, 8)
          .map((t) => `${t.ms} ms  ${t.was} (${t.zeilen} Zeilen)`)
          .join('\n'),
    );
    expect(zeiten.length).toBeGreaterThanOrEqual(144);
    expect(zeiten.filter((t) => t.ms >= GRENZE_MS)).toEqual([]);
  },
  120_000,
);
