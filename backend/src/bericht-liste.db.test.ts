// Berichtsübersicht mit Filtern (F-09) gegen die echte PostgreSQL.
import { randomBytes, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp } from './app.js';
import { SESSION_COOKIE } from './auth.js';
import { SEITE } from './bericht-liste.js';
import { parseEnv, postgresUrl } from './config.js';
import { createDb, withOrg, type Tx } from './db.js';
import {
  benutzer,
  berichtBehinderung,
  berichtStunde,
  mitarbeiter,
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
  id: string;
  cookie: string;
}

let orgId: string;
let bauleitung: Person;
let m1: Person;
let m2: Person;
const projekte: string[] = [];
const personen: string[] = [];

interface Erwartet {
  id: string;
  berichtsdatum: string;
  status: string;
  projektId: string;
  erfasser: string;
  mitarbeiter: string[];
}
const alle: Erwartet[] = [];

function als<T>(p: { id: string }, work: (tx: Tx) => Promise<T>) {
  return withOrg(appDb.db, orgId, work, p.id);
}

async function person(rolle: Rolle): Promise<Person> {
  const [row] = await withOrg(appDb.db, orgId, (tx) =>
    tx
      .insert(benutzer)
      .values({
        orgId,
        email: `${randomUUID()}@liste.example`,
        name: rolle,
        rolle,
      })
      .returning(),
  );
  const id = row!.id;
  return { id, cookie: await cookieMit(sessionKey, { benutzerId: id, orgId }) };
}

async function bericht(
  erfasser: Person,
  berichtsdatum: string,
  projektId: string,
  mit: string[],
  entfernt: string[] = [],
  status: 'entwurf' | 'freigegeben' = 'entwurf',
) {
  const id = await als(erfasser, async (tx) => {
    const [kopf] = await tx
      .insert(tagesbericht)
      .values({ orgId, projektId, berichtsdatum, erfasstVon: erfasser.id })
      .returning();
    const zeilen = [
      ...mit.map((m) => ({ mitarbeiterId: m, entferntAm: null })),
      ...entfernt.map((m) => ({ mitarbeiterId: m, entferntAm: new Date() })),
    ];
    if (zeilen.length) {
      await tx.insert(berichtStunde).values(
        zeilen.map((z) => ({
          ...z,
          orgId,
          tagesberichtId: kopf!.id,
          taetigkeit: 'x',
          stunden: '1',
        })),
      );
    }
    if (status === 'freigegeben') {
      await tx
        .update(tagesbericht)
        .set({ status })
        .where(eq(tagesbericht.id, kopf!.id));
    }
    return kopf!.id;
  });
  alle.push({
    id,
    berichtsdatum,
    status,
    projektId,
    erfasser: erfasser.id,
    mitarbeiter: mit,
  });
  return id;
}

function abruf(p: Person, query: Record<string, string> = {}) {
  return app.inject({
    method: 'GET',
    url: '/api/berichte',
    query,
    cookies: { [SESSION_COOKIE]: p.cookie },
  });
}

/** Alle Seiten nacheinander. */
async function ids(p: Person, query: Record<string, string> = {}) {
  const gefunden: string[] = [];
  let nach: string | null = null;
  do {
    const res = await abruf(p, nach ? { ...query, nach } : query);
    expect(res.statusCode).toBe(200);
    const body = res.json<{ berichte: { id: string }[]; weiter: string }>();
    expect(body.berichte.length).toBeLessThanOrEqual(SEITE);
    gefunden.push(...body.berichte.map((b) => b.id));
    nach = body.weiter;
  } while (nach);
  return gefunden;
}

function erwartet(p: Person, passt: (b: Erwartet) => boolean) {
  return alle
    .filter((b) => (p === bauleitung || b.erfasser === p.id) && passt(b))
    .sort((x, y) =>
      `${x.berichtsdatum}_${x.id}` < `${y.berichtsdatum}_${y.id}` ? 1 : -1,
    )
    .map((b) => b.id);
}

beforeAll(async () => {
  await app.ready();
  const [org] = await owner.db
    .insert(organisation)
    .values({ name: `Liste-Test ${randomUUID()}` })
    .returning();
  orgId = org!.id;
  bauleitung = await person('bauleitung');
  m1 = await person('mitarbeiter');
  m2 = await person('mitarbeiter');
  await als(bauleitung, async (tx) => {
    for (const nummer of ['1', '2', '3']) {
      const [p] = await tx
        .insert(projekt)
        .values({ orgId, nummer, name: `Bau ${nummer}` })
        .returning();
      projekte.push(p!.id);
      const [m] = await tx
        .insert(mitarbeiter)
        .values({ orgId, personalnummer: nummer, name: `Person ${nummer}` })
        .returning();
      personen.push(m!.id);
    }
  });
  // 70 Berichte, viele am selben Tag, damit Seiten mitten im Tag enden.
  for (let i = 0; i < 70; i++) {
    await bericht(
      [m1, m2, bauleitung][i % 3]!,
      `2026-${i % 2 ? '10' : '11'}-${i % 5 ? '05' : '20'}`,
      projekte[i % 3]!,
      i % 4 ? [personen[i % 2]!] : [],
      i % 4 ? [] : [personen[0]!],
      i % 5 === 1 ? 'entwurf' : 'freigegeben',
    );
  }
  await als(bauleitung, async (tx) => {
    await tx
      .update(projekt)
      .set({ status: 'archiviert', archiviertAm: new Date() })
      .where(eq(projekt.id, projekte[2]!));
    await tx
      .update(mitarbeiter)
      .set({ aktiv: false })
      .where(eq(mitarbeiter.id, personen[1]!));
  });
});

afterAll(async () => {
  await app.close();
  if (orgId) {
    await berichteLoeschen(owner.db, orgId, bauleitung.id);
    await withOrg(owner.db, orgId, (tx) =>
      tx.delete(benutzer).where(eq(benutzer.orgId, orgId)),
    );
    await owner.db.delete(organisation).where(eq(organisation.id, orgId));
  }
  await Promise.all([appDb.close(), owner.close()]);
});

describe('Filter', () => {
  it('jede Kombination liefert genau die erwarteten Berichte in Reihenfolge', async () => {
    let treffer = 0;
    for (const p of [bauleitung, m1, m2]) {
      for (const projektId of [undefined, projekte[0], projekte[2]]) {
        for (const [von, bis] of [
          [],
          ['2026-11-01'],
          [undefined, '2026-10-31'],
          ['2026-10-05', '2026-10-05'],
        ]) {
          for (const mitarbeiterId of [undefined, ...personen]) {
            for (const status of [
              undefined,
              'entwurf',
              'freigegeben',
              'storniert',
            ]) {
              const query = Object.fromEntries(
                Object.entries({ projektId, von, bis, mitarbeiterId, status })
                  .filter(([, v]) => v !== undefined)
                  .map(([k, v]) => [k, String(v)]),
              );
              const soll = erwartet(
                p,
                (b) =>
                  (!projektId || b.projektId === projektId) &&
                  (!von || b.berichtsdatum >= von) &&
                  (!bis || b.berichtsdatum <= bis) &&
                  (!mitarbeiterId || b.mitarbeiter.includes(mitarbeiterId)) &&
                  (!status || b.status === status),
              );
              treffer += soll.length;
              expect(await ids(p, query), JSON.stringify(query)).toEqual(soll);
            }
          }
        }
      }
    }
    expect(treffer).toBeGreaterThan(1000);
  }, 60_000);

  it('Mitarbeiter sehen nur eigene Berichte, die Bauleitung alle', async () => {
    const eins = await ids(m1);
    const zwei = await ids(m2);
    expect(eins.length).toBeGreaterThan(0);
    expect(eins.filter((id) => zwei.includes(id))).toEqual([]);
    expect(await ids(bauleitung)).toHaveLength(alle.length);
  });

  it('findet entfernte Stundenzeilen nicht', async () => {
    const id = await bericht(
      m1,
      '2026-09-01',
      projekte[0]!,
      [],
      [personen[2]!],
    );
    expect(await ids(m1, { mitarbeiterId: personen[2]! })).not.toContain(id);
  });

  it('zeigt Berichte archivierter Projekte gekennzeichnet', async () => {
    const res = await abruf(bauleitung, { projektId: projekte[2]! });
    for (const b of res.json().berichte) {
      expect(b.projekt).toEqual({
        nummer: '3',
        name: 'Bau 3',
        archiviert: true,
      });
    }
    const [erster] = res.json().berichte;
    expect(Object.keys(erster).sort()).toEqual(
      [
        'id',
        'berichtsdatum',
        'status',
        'erfasstVon',
        'eigener',
        'projekt',
        'stundenSumme',
        'behinderungen',
      ].sort(),
    );
  });

  it.each([
    [{ projektId: 'x' }, 'Projekt ist ungültig'],
    [{ mitarbeiterId: '' }, 'Mitarbeiter ist ungültig'],
    [{ von: '2026-02-30' }, 'Von: Datum ist ungültig'],
    [{ bis: '0001-01-01' }, 'Bis: Datum ist ungültig'],
    [{ status: 'offen' }, 'Status ist ungültig'],
    [{ von: '2026-11-02', bis: '2026-11-01' }, 'Bis darf nicht vor Von liegen'],
    [{ nach: 'x' }, 'Seite ist ungültig'],
    [{ nach: '2026-11-01_x' }, 'Seite ist ungültig'],
    [{ nach: `2026-11-01_${randomUUID()}_x` }, 'Seite ist ungültig'],
  ])('lehnt %j ab', async (query, meldung) => {
    const res = await abruf(m1, query as unknown as Record<string, string>);
    expect(res.statusCode).toBe(400);
    expect(res.json().fehler).toBe(meldung);
  });

  it('lehnt doppelte Parameter ab und verlangt eine Sitzung', async () => {
    const doppelt = await app.inject({
      method: 'GET',
      url: '/api/berichte?status=entwurf&status=freigegeben',
      cookies: { [SESSION_COOKIE]: m1.cookie },
    });
    expect(doppelt.statusCode).toBe(400);
    for (const url of ['/api/berichte', '/api/berichtsfilter']) {
      expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
    }
  });
});

describe('Stundensumme und Behinderungen je Eintrag', () => {
  it('zählen nur nicht entfernte Zeilen', async () => {
    const id = await als(m1, async (tx) => {
      const [kopf] = await tx
        .insert(tagesbericht)
        .values({
          orgId,
          projektId: projekte[0]!,
          berichtsdatum: '2030-01-02',
          erfasstVon: m1.id,
        })
        .returning();
      const zeile = { orgId, tagesberichtId: kopf!.id, taetigkeit: 'x' };
      await tx.insert(berichtStunde).values([
        { ...zeile, mitarbeiterId: personen[0]!, stunden: '7.5' },
        { ...zeile, mitarbeiterId: personen[1]!, stunden: '1.25' },
        // Entfernt: zählt nicht.
        {
          ...zeile,
          mitarbeiterId: personen[2]!,
          stunden: '9',
          entferntAm: new Date(),
        },
      ]);
      const behinderung = {
        orgId,
        tagesberichtId: kopf!.id,
        art: 'wetter' as const,
        ausfallstunden: '1',
        betroffenePersonen: 1,
        beschreibung: 'Regen',
      };
      await tx
        .insert(berichtBehinderung)
        .values([
          behinderung,
          behinderung,
          { ...behinderung, entferntAm: new Date() },
        ]);
      return kopf!.id;
    });
    for (const p of [m1, bauleitung]) {
      const res = await abruf(p, { von: '2030-01-02', bis: '2030-01-02' });
      expect(res.json().berichte).toEqual([
        expect.objectContaining({ id, stundenSumme: 8.75, behinderungen: 2 }),
      ]);
    }
    // Ohne Zeilen: 0 und 0.
    const leer = await bericht(m1, '2030-01-03', projekte[0]!, []);
    const res = await abruf(m1, { von: '2030-01-03', bis: '2030-01-03' });
    expect(res.json().berichte).toEqual([
      expect.objectContaining({ id: leer, stundenSumme: 0, behinderungen: 0 }),
    ]);
    // Wer den Bericht nicht sieht, bekommt auch die Summen nicht.
    expect(await ids(m2, { von: '2030-01-02', bis: '2030-01-02' })).toEqual([]);
  });
});

describe('Blättern', () => {
  it('bleibt lückenlos, wenn zwischendurch ein neuerer Bericht entsteht', async () => {
    const vorher = await ids(bauleitung);
    const erste = (await abruf(bauleitung)).json();
    await bericht(m1, '2026-12-01', projekte[0]!, []);
    const rest = await ids(bauleitung, { nach: erste.weiter });
    expect([
      ...erste.berichte.map((b: { id: string }) => b.id),
      ...rest,
    ]).toEqual(vorher);
  });

  it('meldet keine weitere Seite, wenn die letzte genau voll ist', async () => {
    const datum = '2020-01-01';
    for (let i = 0; i < SEITE; i++) await bericht(m2, datum, projekte[0]!, []);
    const res = await abruf(m2, { bis: datum });
    expect(res.json().berichte).toHaveLength(SEITE);
    expect(res.json().weiter).toBeNull();
  });
});

describe('Filterwerte', () => {
  it('enthalten auch archivierte Projekte und deaktivierte Mitarbeiter', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/berichtsfilter',
      cookies: { [SESSION_COOKIE]: m1.cookie },
    });
    expect(res.json()).toEqual({
      projekte: projekte.map((id, i) => ({
        id,
        nummer: `${i + 1}`,
        name: `Bau ${i + 1}`,
        archiviert: i === 2,
      })),
      mitarbeiter: personen.map((id, i) => ({
        id,
        name: `Person ${i + 1}`,
        aktiv: i !== 1,
      })),
    });
  });

  it('die Liste verträgt IDs in Großschreibung', async () => {
    expect(await ids(m1, { projektId: projekte[0]!.toUpperCase() })).toEqual(
      await ids(m1, { projektId: projekte[0]! }),
    );
  });
});
