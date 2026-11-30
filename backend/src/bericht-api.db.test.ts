// Routen zum Tagesbericht gegen die echte PostgreSQL (F-05, F-16, R-5.1, NF-10).
import { randomBytes, randomUUID } from 'node:crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp } from './app.js';
import { SESSION_COOKIE } from './auth.js';
import { parseEnv, postgresUrl } from './config.js';
import { createDb, withOrg, type Tx } from './db.js';
import {
  benutzer,
  berichtStunde,
  geraet,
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

const appDb = createDb(env.DATABASE_URL, { max: 10 });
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
  projektId: string;
  projekt2Id: string;
  mitarbeiterId: string;
  geraetId: string;
}

let a: Org;
let b: Org;
const orgs: Org[] = [];

function als<T>(p: Person, work: (tx: Tx) => Promise<T>) {
  return withOrg(appDb.db, p.orgId, work, p.id);
}

async function neueId(): Promise<string> {
  const [row] = await appDb.db.execute<{ id: string }>(
    sql`select uuidv7() as id`,
  );
  return row!.id;
}

async function anlegen(name: string): Promise<Org> {
  const [org] = await owner.db
    .insert(organisation)
    .values({ name: `Bericht-API-Test ${name} ${randomUUID()}` })
    .returning();
  const orgId = org!.id;
  async function person(rolle: Rolle): Promise<Person> {
    const [row] = await withOrg(appDb.db, orgId, (tx) =>
      tx
        .insert(benutzer)
        .values({
          orgId,
          email: `${randomUUID()}@bericht-api.example`,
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
  }
  const bauleitung = await person('bauleitung');
  const m1 = await person('mitarbeiter');
  const m2 = await person('mitarbeiter');
  const stamm = await als(bauleitung, async (tx) => ({
    projektId: await neuesProjekt(tx, orgId),
    projekt2Id: await neuesProjekt(tx, orgId),
    mitarbeiterId: await neuerMitarbeiter(tx, orgId),
    geraetId: await neuesGeraet(tx, orgId),
  }));
  const o = { orgId, bauleitung, m1, m2, ...stamm };
  orgs.push(o);
  return o;
}

async function neuesProjekt(tx: Tx, orgId: string) {
  const [row] = await tx
    .insert(projekt)
    .values({ orgId, nummer: '1', name: 'Bau' })
    .returning();
  return row!.id;
}

async function neuerMitarbeiter(tx: Tx, orgId: string) {
  const [row] = await tx
    .insert(mitarbeiter)
    .values({ orgId, personalnummer: '1', name: 'Person' })
    .returning();
  return row!.id;
}

async function neuesGeraet(tx: Tx, orgId: string) {
  const [row] = await tx
    .insert(geraet)
    .values({ orgId, kennung: 'G', bezeichnung: 'Bagger' })
    .returning();
  return row!.id;
}

function anfrage(p: Person, options: InjectOptions) {
  return app.inject({ ...options, cookies: { [SESSION_COOKIE]: p.cookie } });
}

function lesen(p: Person, id: string) {
  return anfrage(p, { method: 'GET', url: `/api/berichte/${id}` });
}

beforeAll(async () => {
  await app.ready();
  a = await anlegen('a');
  b = await anlegen('b');
});

afterAll(async () => {
  await app.close();
  for (const o of orgs) {
    await berichteLoeschen(owner.db, o.orgId, o.bauleitung.id);
    await withOrg(owner.db, o.orgId, (tx) =>
      tx.delete(benutzer).where(eq(benutzer.orgId, o.orgId)),
    );
  }
  if (orgs.length) {
    await owner.db.delete(organisation).where(
      inArray(
        organisation.id,
        orgs.map((o) => o.orgId),
      ),
    );
  }
  await Promise.all([appDb.close(), owner.close()]);
});

describe('Auswahllisten', () => {
  it('zeigen nur nicht archivierte Projekte, aktive Mitarbeiter und Geräte', async () => {
    const weg = await als(a.bauleitung, async (tx) => {
      const p = await neuesProjekt(tx, a.orgId);
      await archivieren(tx, p);
      const m = await neuerMitarbeiter(tx, a.orgId);
      await deaktivieren(tx, 'mitarbeiter', m);
      const g = await neuesGeraet(tx, a.orgId);
      await deaktivieren(tx, 'geraet', g);
      return [p, m, g];
    });
    const res = await anfrage(a.m1, { method: 'GET', url: '/api/auswahl' });
    expect(res.statusCode).toBe(200);
    for (const id of [a.projektId, a.mitarbeiterId, a.geraetId]) {
      expect(res.body).toContain(id);
    }
    for (const id of weg) expect(res.body).not.toContain(id);
  });
});

async function archivieren(tx: Tx, id: string) {
  await tx
    .update(projekt)
    .set({ status: 'archiviert', archiviertAm: new Date() })
    .where(eq(projekt.id, id));
}

async function deaktivieren(tx: Tx, art: 'mitarbeiter' | 'geraet', id: string) {
  if (art === 'mitarbeiter') {
    await tx
      .update(mitarbeiter)
      .set({ aktiv: false })
      .where(eq(mitarbeiter.id, id));
  } else {
    await tx.update(geraet).set({ aktiv: false }).where(eq(geraet.id, id));
  }
}

describe('Lesen', () => {
  it('liefert den Bericht ohne entfernte Zeilen; 404 für andere Mitarbeiter und Organisationen', async () => {
    const id = await als(a.m1, async (tx) => {
      const [kopf] = await tx
        .insert(tagesbericht)
        .values({
          orgId: a.orgId,
          projektId: a.projektId,
          berichtsdatum: '2026-11-30',
          erfasstVon: a.m1.id,
          temperaturC: '3.5',
        })
        .returning();
      const zeile = {
        orgId: a.orgId,
        tagesberichtId: kopf!.id,
        mitarbeiterId: a.mitarbeiterId,
        stunden: '7.5',
      };
      await tx.insert(berichtStunde).values([
        { ...zeile, taetigkeit: 'bleibt' },
        { ...zeile, taetigkeit: 'entfernt', entferntAm: new Date() },
      ]);
      return kopf!.id;
    });
    const eigener = await lesen(a.m1, id);
    expect(eigener.statusCode).toBe(200);
    expect(eigener.json()).toMatchObject({
      id,
      status: 'entwurf',
      eigener: true,
      temperaturC: 3.5,
      projekt: { waehlbar: true },
      stunden: [{ taetigkeit: 'bleibt', stunden: 7.5, waehlbar: true }],
    });
    expect(eigener.json().stunden).toHaveLength(1);

    const bauleitung = await lesen(a.bauleitung, id);
    expect(bauleitung.statusCode).toBe(200);
    expect(bauleitung.json().eigener).toBe(false);

    for (const p of [a.m2, b.m1, b.bauleitung]) {
      const res = await lesen(p, id);
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ fehler: 'Bericht nicht gefunden' });
    }
    for (const unbekannt of [await neueId(), 'keine-uuid']) {
      expect((await lesen(a.m1, unbekannt)).body).toBe(
        (await lesen(a.m2, id)).body,
      );
    }
  });

  it('verlangt eine Sitzung', async () => {
    for (const url of ['/api/auswahl', `/api/berichte/${await neueId()}`]) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(401);
    }
  });
});
