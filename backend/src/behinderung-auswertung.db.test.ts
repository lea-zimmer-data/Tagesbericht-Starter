// Behinderungsübersicht (F-16) gegen die echte PostgreSQL. Die Erwartungswerte
// sind von Hand gerechnet und stehen als Zahlen im Test.
import { randomBytes, randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp } from './app.js';
import { SESSION_COOKIE } from './auth.js';
import { ladeAuswertung } from './behinderung-auswertung.js';
import { parseEnv, postgresUrl } from './config.js';
import { createDb, withOrg } from './db.js';
import {
  benutzer,
  berichtBehinderung,
  organisation,
  projekt,
  tagesbericht,
  type Rolle,
} from './schema.js';
import { berichteLoeschen } from './test-bericht.js';
import { cookieMit } from './test-cookie.js';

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

interface Person {
  orgId: string;
  id: string;
  cookie: string;
}
interface Org {
  orgId: string;
  bauleitung: Person;
  m1: Person;
  m2: Person;
  p1: string;
  p2: string;
}
let a: Org;
let b: Org;
const r: Record<string, string> = {};

type Art =
  'wetter' | 'leitungsfund' | 'lieferung' | 'genehmigung' | 'sonstiges';
interface Zeile {
  art: Art;
  h: string;
  p: number;
  entfernt?: boolean;
}

async function anlegen(): Promise<Org> {
  const [org] = await owner.db
    .insert(organisation)
    .values({ name: `Behinderung-Test ${randomUUID()}` })
    .returning();
  const orgId = org!.id;
  const person = async (rolle: Rolle): Promise<Person> => {
    const [row] = await withOrg(appDb.db, orgId, (tx) =>
      tx
        .insert(benutzer)
        .values({
          orgId,
          email: `${randomUUID()}@behinderung.example`,
          name: rolle,
          rolle,
        })
        .returning(),
    );
    const id = row!.id;
    return {
      orgId,
      id,
      cookie: await cookieMit(sessionKey, { benutzerId: id, orgId }),
    };
  };
  const bauleitung = await person('bauleitung');
  const [p1, p2] = await withOrg(
    appDb.db,
    orgId,
    async (tx) =>
      (
        await tx
          .insert(projekt)
          .values([
            { orgId, nummer: 'P-1', name: 'Baustelle Eins' },
            { orgId, nummer: 'P-2', name: 'Baustelle Zwei' },
          ])
          .returning()
      ).map((p) => p.id),
    bauleitung.id,
  );
  return {
    orgId,
    bauleitung,
    m1: await person('mitarbeiter'),
    m2: await person('mitarbeiter'),
    p1: p1!,
    p2: p2!,
  };
}

async function bericht(
  wer: Person,
  projektId: string,
  berichtsdatum: string,
  zeilen: Zeile[],
  freigegeben = true,
) {
  return withOrg(
    appDb.db,
    wer.orgId,
    async (tx) => {
      const [kopf] = await tx
        .insert(tagesbericht)
        .values({
          orgId: wer.orgId,
          projektId,
          berichtsdatum,
          erfasstVon: wer.id,
        })
        .returning();
      for (const z of zeilen) {
        await tx.insert(berichtBehinderung).values({
          orgId: wer.orgId,
          tagesberichtId: kopf!.id,
          art: z.art,
          ausfallstunden: z.h,
          betroffenePersonen: z.p,
          beschreibung: `${z.art} ${z.h} h`,
          entferntAm: z.entfernt ? new Date() : null,
        });
      }
      if (freigegeben) {
        await tx
          .update(tagesbericht)
          .set({ status: 'freigegeben' })
          .where(eq(tagesbericht.id, kopf!.id));
      }
      return kopf!.id;
    },
    wer.id,
  );
}

beforeAll(async () => {
  await app.ready();
  a = await anlegen();
  b = await anlegen();
  // Bestand mit Personenstunden (Dauer × Personen):
  r.R1 = await bericht(a.m1, a.p1, '2026-10-01', [
    { art: 'wetter', h: '2.5', p: 4 }, // 10
    { art: 'leitungsfund', h: '1.5', p: 2 }, // 3
    { art: 'genehmigung', h: '8', p: 9, entfernt: true }, // zählt nicht
  ]);
  r.R2 = await bericht(a.m1, a.p1, '2026-10-31', [
    { art: 'wetter', h: '0.5', p: 3 }, // 1,5
  ]);
  r.R3 = await bericht(a.m2, a.p2, '2026-10-15', [
    { art: 'wetter', h: '4', p: 1 }, // 4
    { art: 'sonstiges', h: '6.25', p: 8 }, // 50
  ]);
  r.R4 = await bericht(a.m1, a.p1, '2026-09-30', [
    { art: 'lieferung', h: '3', p: 5 }, // 15
  ]);
  r.R5 = await bericht(a.m1, a.p2, '2026-11-01', [
    { art: 'genehmigung', h: '2', p: 2 }, // 4
  ]);
  r.R6 = await bericht(
    a.m1,
    a.p1,
    '2026-10-10',
    [{ art: 'wetter', h: '7', p: 7 }], // Entwurf, zählt nicht
    false,
  );
  r.R7 = await bericht(a.bauleitung, a.p2, '2026-10-20', [
    { art: 'lieferung', h: '1.25', p: 6 }, // 7,5
  ]);
  r.B1 = await bericht(b.m1, b.p1, '2026-10-05', [
    { art: 'wetter', h: '9', p: 9 }, // andere Organisation
  ]);
});

afterAll(async () => {
  await app.close();
  for (const o of [a, b].filter(Boolean)) {
    await berichteLoeschen(owner.db, o.orgId, o.bauleitung.id);
    await withOrg(owner.db, o.orgId, (tx) =>
      tx.delete(benutzer).where(eq(benutzer.orgId, o.orgId)),
    );
    await owner.db.delete(organisation).where(eq(organisation.id, o.orgId));
  }
  await Promise.all([appDb.close(), owner.close()]);
});

function auswertung(p: Person, query: Record<string, string> = {}) {
  return app.inject({
    method: 'GET',
    url: '/api/behinderungen',
    query,
    cookies: { [SESSION_COOKIE]: p.cookie },
  });
}

/** [Art, Anzahl, Ausfallstunden, Personenstunden] */
type Erwartet = [Art | 'gesamt', number, number, number][];

async function summen(p: Person, query: Record<string, string> = {}) {
  const res = await auswertung(p, query);
  expect(res.statusCode).toBe(200);
  const { summen: s } = res.json();
  return [
    ...s.jeArt.map(
      (x: {
        art: Art;
        anzahl: number;
        ausfallstunden: number;
        personenstunden: number;
      }) => [x.art, x.anzahl, x.ausfallstunden, x.personenstunden],
    ),
    [
      'gesamt',
      s.gesamt.anzahl,
      s.gesamt.ausfallstunden,
      s.gesamt.personenstunden,
    ],
  ];
}

const OKTOBER = { von: '2026-10-01', bis: '2026-10-31' };

describe('Summen gegen den nachgerechneten Bestand', () => {
  it.each<[string, () => Person, Record<string, string>, Erwartet]>([
    [
      'Bauleitung, Oktober: Grenztage zählen, Entwurf und entfernte Zeile nicht',
      () => a.bauleitung,
      OKTOBER,
      [
        ['wetter', 3, 7, 15.5],
        ['leitungsfund', 1, 1.5, 3],
        ['lieferung', 1, 1.25, 7.5],
        ['sonstiges', 1, 6.25, 50],
        ['gesamt', 6, 16, 76],
      ],
    ],
    [
      'Bauleitung, ohne Filter',
      () => a.bauleitung,
      {},
      [
        ['wetter', 3, 7, 15.5],
        ['leitungsfund', 1, 1.5, 3],
        ['lieferung', 2, 4.25, 22.5],
        ['genehmigung', 1, 2, 4],
        ['sonstiges', 1, 6.25, 50],
        ['gesamt', 8, 21, 95],
      ],
    ],
    [
      'Bauleitung, Oktober, Baustelle 1',
      () => a.bauleitung,
      { ...OKTOBER, projektId: 'p1' },
      [
        ['wetter', 2, 3, 11.5],
        ['leitungsfund', 1, 1.5, 3],
        ['gesamt', 3, 4.5, 14.5],
      ],
    ],
    [
      'Bauleitung, nur Art Wetter',
      () => a.bauleitung,
      { art: 'wetter' },
      [
        ['wetter', 3, 7, 15.5],
        ['gesamt', 3, 7, 15.5],
      ],
    ],
    [
      'Bauleitung, ein Tag (Von = Bis = 01.10.)',
      () => a.bauleitung,
      { von: '2026-10-01', bis: '2026-10-01' },
      [
        ['wetter', 1, 2.5, 10],
        ['leitungsfund', 1, 1.5, 3],
        ['gesamt', 2, 4, 13],
      ],
    ],
    [
      'Bauleitung, nur Von 31.10.',
      () => a.bauleitung,
      { von: '2026-10-31' },
      [
        ['wetter', 1, 0.5, 1.5],
        ['genehmigung', 1, 2, 4],
        ['gesamt', 2, 2.5, 5.5],
      ],
    ],
    [
      'Bauleitung, nur Bis 30.09.',
      () => a.bauleitung,
      { bis: '2026-09-30' },
      [
        ['lieferung', 1, 3, 15],
        ['gesamt', 1, 3, 15],
      ],
    ],
    [
      'Mitarbeiter 1, Oktober: nur eigene Berichte',
      () => a.m1,
      OKTOBER,
      [
        ['wetter', 2, 3, 11.5],
        ['leitungsfund', 1, 1.5, 3],
        ['gesamt', 3, 4.5, 14.5],
      ],
    ],
    [
      'Mitarbeiter 2, ohne Filter',
      () => a.m2,
      {},
      [
        ['wetter', 1, 4, 4],
        ['sonstiges', 1, 6.25, 50],
        ['gesamt', 2, 10.25, 54],
      ],
    ],
    [
      'Bauleitung, leerer Zeitraum',
      () => a.bauleitung,
      { von: '2027-01-01' },
      [['gesamt', 0, 0, 0]],
    ],
  ])('%s', async (_, wer, query, erwartet) => {
    const q = { ...query };
    if (q.projektId === 'p1') q.projektId = a.p1;
    expect(await summen(wer(), q)).toEqual(erwartet);
  });
});

describe('Zeilen', () => {
  it('zeigen alle Angaben, sortiert nach Datum, und führen zum Bericht', async () => {
    const res = await auswertung(a.bauleitung, OKTOBER);
    const { zeilen, nurEigene } = res.json();
    expect(nurEigene).toBe(false);
    expect(
      zeilen.map((z: { berichtId: string; art: string }) => [
        z.berichtId,
        z.art,
      ]),
    ).toEqual([
      [r.R1, expect.any(String)],
      [r.R1, expect.any(String)],
      [r.R3, expect.any(String)],
      [r.R3, expect.any(String)],
      [r.R7, 'lieferung'],
      [r.R2, 'wetter'],
    ]);
    const sonstiges = zeilen.find(
      (z: { art: string }) => z.art === 'sonstiges',
    );
    expect(sonstiges).toEqual({
      id: expect.any(String),
      berichtId: r.R3,
      berichtsdatum: '2026-10-15',
      projekt: { nummer: 'P-2', name: 'Baustelle Zwei', archiviert: false },
      art: 'sonstiges',
      ausfallstunden: 6.25,
      betroffenePersonen: 8,
      personenstunden: 50,
      beschreibung: 'sonstiges 6.25 h',
    });
    // Jede Zeile führt zu einem Bericht, den derselbe Benutzer öffnen kann.
    for (const id of new Set(
      zeilen.map((z: { berichtId: string }) => z.berichtId),
    )) {
      const bericht = await app.inject({
        method: 'GET',
        url: `/api/berichte/${id}`,
        cookies: { [SESSION_COOKIE]: a.bauleitung.cookie },
      });
      expect(bericht.statusCode).toBe(200);
    }
  });

  it('Mitarbeiter bekommen den Hinweis auf eigene Berichte', async () => {
    const res = await auswertung(a.m1);
    expect(res.json().nurEigene).toBe(true);
    expect(res.body).not.toContain(r.R3);
  });

  it('enthalten nichts aus anderen Organisationen', async () => {
    const res = await auswertung(a.bauleitung);
    expect(res.body).not.toContain(r.B1);
    expect(await summen(b.bauleitung)).toEqual([
      ['wetter', 1, 9, 81],
      ['gesamt', 1, 9, 81],
    ]);
  });

  it('leer bei leerem Zeitraum', async () => {
    const res = await auswertung(a.bauleitung, { von: '2027-01-01' });
    expect(res.json()).toEqual({
      zeilen: [],
      summen: {
        jeArt: [],
        gesamt: { anzahl: 0, ausfallstunden: 0, personenstunden: 0 },
      },
      nurEigene: false,
    });
  });
});

describe('Stornierte Berichte', () => {
  // Die Anwendung kennt noch keinen Übergang nach storniert (F-11). Nur hier
  // setzt die Migrationsrolle ihn mit kurz abgeschaltetem Status-Trigger, in
  // einer Transaktion, die danach zurückgerollt wird. Die Auswertung läuft in
  // derselben Transaktion unter denselben Policies (FORCE).
  it('zählen nicht', async () => {
    let ergebnis: Awaited<ReturnType<typeof ladeAuswertung>> | undefined;
    await expect(
      owner.db.transaction(async (tx) => {
        await tx.execute(
          sql`alter table tagesbericht disable trigger tagesbericht_status`,
        );
        await tx.execute(
          sql`select set_config('app.current_org', ${a.orgId}, true)`,
        );
        const als = (id: string) =>
          tx.execute(
            sql`select set_config('app.current_benutzer', ${id}, true)`,
          );
        // Ändern darf nur der Erfasser (Policy), lesen die Bauleitung.
        await als(a.m2.id);
        const geaendert = await tx
          .update(tagesbericht)
          .set({ status: 'storniert' })
          .where(eq(tagesbericht.id, r.R3!))
          .returning();
        expect(geaendert).toHaveLength(1);
        await als(a.bauleitung.id);
        ergebnis = await ladeAuswertung(tx, OKTOBER);
        tx.rollback();
      }),
    ).rejects.toThrow(/rollback/i);
    // Oktober ohne R3 (wetter 4 h × 1, sonstiges 6,25 h × 8).
    expect(ergebnis!.summen).toEqual({
      jeArt: [
        { art: 'wetter', anzahl: 2, ausfallstunden: 3, personenstunden: 11.5 },
        {
          art: 'leitungsfund',
          anzahl: 1,
          ausfallstunden: 1.5,
          personenstunden: 3,
        },
        {
          art: 'lieferung',
          anzahl: 1,
          ausfallstunden: 1.25,
          personenstunden: 7.5,
        },
      ],
      gesamt: { anzahl: 4, ausfallstunden: 5.75, personenstunden: 22 },
    });
    // Zurückgerollt: Bericht wieder freigegeben, Trigger wieder aktiv.
    const [kopf] = await withOrg(
      appDb.db,
      a.orgId,
      (tx) => tx.select().from(tagesbericht).where(eq(tagesbericht.id, r.R3!)),
      a.bauleitung.id,
    );
    expect(kopf!.status).toBe('freigegeben');
    const [trigger] = await owner.db.execute<{ tgenabled: string }>(
      sql`select tgenabled from pg_trigger where tgname = 'tagesbericht_status'`,
    );
    expect(trigger!.tgenabled).toBe('O');
  });
});

describe('Eingaben', () => {
  it.each([
    [{ projektId: 'x' }, 'Projekt ist ungültig'],
    [{ von: '2026-02-30' }, 'Von: Datum ist ungültig'],
    [{ art: 'streik' }, 'Art ist ungültig'],
    [{ von: '2026-11-02', bis: '2026-11-01' }, 'Bis darf nicht vor Von liegen'],
  ])('lehnt %j ab', async (query, meldung) => {
    const res = await auswertung(a.bauleitung, query);
    expect(res.statusCode).toBe(400);
    expect(res.json().fehler).toBe(meldung);
  });

  it('verlangt eine Sitzung', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/behinderungen' });
    expect(res.statusCode).toBe(401);
  });
});
