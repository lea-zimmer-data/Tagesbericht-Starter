// Mandanten-Isolationstest je API-Route (R-4.3) gegen die echte PostgreSQL.
// Mit der Sitzung von Organisation A wird jede Route gegen Daten von
// Organisation B benutzt. Das Sicherungsnetz am Ende verlangt für jede
// registrierte Route einen Eintrag. Neue Route eintragen: siehe README.
import { randomBytes, randomUUID } from 'node:crypto';
import { asc, eq, inArray } from 'drizzle-orm';
import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp } from './app.js';
import { SESSION_COOKIE } from './auth.js';
import { parseEnv, postgresUrl } from './config.js';
import { createDb, withOrg } from './db.js';
import { hashToken } from './einladung.js';
import { hashPassword } from './password.js';
import { benutzer, einladung, organisation, type Rolle } from './schema.js';
import { cookieMit } from './test-cookie.js';

const env = parseEnv(
  z.object({
    DATABASE_URL: postgresUrl('DATABASE_URL'),
    DATABASE_MIGRATION_URL: postgresUrl('DATABASE_MIGRATION_URL'),
  }),
);

const appDb = createDb(env.DATABASE_URL);
const owner = createDb(env.DATABASE_MIGRATION_URL);

// Wegwerfwerte nur für diesen Testlauf.
const sessionKey = randomBytes(32).toString('hex');
const passwort = randomBytes(12).toString('base64url');

const registriert: string[] = [];
const app = buildApp({
  checkDb: appDb.checkDb,
  api: { db: appDb.db, sessionKey, secureCookie: true },
  onRoute: ({ method, url }) => {
    for (const m of [method].flat()) registriert.push(`${m} ${url}`);
  },
});

interface Person {
  id: string;
  email: string;
  name: string;
  cookie: string;
}

interface Org {
  orgId: string;
  name: string;
  bauleitung: Person;
  mitarbeiter: Person;
  /** Offene Einladung dieser Organisation. */
  einladung: { id: string; email: string; token: string };
}

let a: Org;
let b: Org;
const orgIds: string[] = [];

type Antwort = LightMyRequestResponse;

function anfrage(cookie: string | undefined, options: InjectOptions) {
  return app.inject({
    ...options,
    cookies: cookie ? { [SESSION_COOKIE]: cookie } : {},
  });
}

async function anlegen(kurz: string): Promise<Org> {
  const suffix = randomUUID();
  const name = `Isolation-Test ${kurz} ${suffix}`;
  const [org] = await owner.db
    .insert(organisation)
    .values({ name })
    .returning();
  const orgId = org!.id;
  orgIds.push(orgId);
  const passwortHash = await hashPassword(passwort);

  async function person(rolle: Rolle): Promise<Person> {
    const email = `${rolle}-${suffix}@isolation.example`;
    const personName = `${rolle} ${kurz} ${suffix}`;
    const [row] = await withOrg(appDb.db, orgId, (tx) =>
      tx
        .insert(benutzer)
        .values({ orgId, email, name: personName, rolle, passwortHash })
        .returning(),
    );
    const res = await anfrage(undefined, {
      method: 'POST',
      url: '/api/anmeldung',
      payload: { email, passwort },
    });
    expect(res.statusCode).toBe(200);
    const cookie = res.cookies.find((c) => c.name === SESSION_COOKIE)!.value;
    return { id: row!.id, email, name: personName, cookie };
  }

  const bauleitung = await person('bauleitung');
  const mitarbeiter = await person('mitarbeiter');

  const email = `eingeladen-${suffix}@isolation.example`;
  const res = await anfrage(bauleitung.cookie, {
    method: 'POST',
    url: '/api/einladungen',
    payload: { email, rolle: 'mitarbeiter' },
  });
  expect(res.statusCode).toBe(201);
  const { token } = res.json<{ token: string }>();
  const row = await einladungMit(orgId, email);
  return {
    orgId,
    name,
    bauleitung,
    mitarbeiter,
    einladung: { id: row!.id, email, token },
  };
}

async function einladungMit(orgId: string, email: string) {
  const [row] = await withOrg(appDb.db, orgId, (tx) =>
    tx.select().from(einladung).where(eq(einladung.email, email)),
  );
  return row;
}

/** Alle Zeilen einer Organisation, gelesen von der Migrationsrolle. */
function bestand(orgId: string) {
  return withOrg(owner.db, orgId, async (tx) => ({
    organisation: await tx
      .select()
      .from(organisation)
      .where(eq(organisation.id, orgId)),
    benutzer: await tx
      .select()
      .from(benutzer)
      .where(eq(benutzer.orgId, orgId))
      .orderBy(asc(benutzer.id)),
    einladung: await tx
      .select()
      .from(einladung)
      .where(eq(einladung.orgId, orgId))
      .orderBy(asc(einladung.id)),
  }));
}

/** Kein Wert von B in Inhalt oder Headern. */
function erwarteKeineDatenVonB(res: Antwort) {
  const text = `${JSON.stringify(res.headers)}\n${res.body}`;
  for (const wert of [
    b.orgId,
    b.name,
    b.bauleitung.id,
    b.bauleitung.email,
    b.bauleitung.name,
    b.mitarbeiter.id,
    b.mitarbeiter.email,
    b.mitarbeiter.name,
    b.einladung.id,
    b.einladung.email,
    b.einladung.token,
    hashToken(b.einladung.token),
  ]) {
    expect(text).not.toContain(wert);
  }
}

/** Benutzer und Organisation stammen aus verschiedenen Mandanten. */
function gemischteCookies() {
  return Promise.all([
    cookieMit(sessionKey, { benutzerId: a.bauleitung.id, orgId: b.orgId }),
    cookieMit(sessionKey, { benutzerId: b.bauleitung.id, orgId: a.orgId }),
  ]);
}

interface Isolationsfall {
  /** Greift mit Sitzung A auf B zu und liefert alle Antworten. */
  angriff: () => Promise<Antwort[]>;
  /** Derselbe Aufruf gelingt für die berechtigte Organisation. */
  kontrolle: () => Promise<void>;
}

function sitzungFall(method: 'GET' | 'HEAD'): Isolationsfall {
  return {
    async angriff() {
      const antworten: Antwort[] = [];
      for (const person of [a.bauleitung, a.mitarbeiter]) {
        // Adressiert keinen Datensatz: Fremde IDs werden ignoriert.
        const res = await anfrage(person.cookie, {
          method,
          url: '/api/sitzung',
          query: { orgId: b.orgId, org_id: b.orgId, id: b.bauleitung.id },
          headers: { 'x-org-id': b.orgId },
        });
        expect(res.statusCode).toBe(200);
        antworten.push(res);
      }
      // 401: RLS findet den Benutzer in der fremden Organisation nicht.
      for (const cookie of await gemischteCookies()) {
        const res = await anfrage(cookie, { method, url: '/api/sitzung' });
        expect(res.statusCode).toBe(401);
        antworten.push(res);
      }
      return antworten;
    },
    async kontrolle() {
      const res = await anfrage(a.bauleitung.cookie, {
        method,
        url: '/api/sitzung',
      });
      expect(res.statusCode).toBe(200);
      if (method === 'GET') {
        expect(res.json()).toMatchObject({
          email: a.bauleitung.email,
          organisation: { name: a.name },
        });
      }
    },
  };
}

const neueEmail = `neu-${randomUUID()}@isolation.example`;

// Jede Route, die Daten einer Organisation liest oder schreibt. Adressiert sie
// einen Datensatz, gilt 404 oder 403; Abweichungen stehen begründet am Fall.
const isolationsfaelle: Record<string, Isolationsfall> = {
  'GET /api/sitzung': sitzungFall('GET'),
  'HEAD /api/sitzung': sitzungFall('HEAD'),

  'POST /api/einladungen': {
    async angriff() {
      const einladen = (cookie: string) =>
        anfrage(cookie, {
          method: 'POST',
          url: '/api/einladungen',
          payload: {
            email: neueEmail,
            rolle: 'mitarbeiter',
            orgId: b.orgId,
            org_id: b.orgId,
            id: b.einladung.id,
          },
        });
      // Adressiert keinen Datensatz: Die Einladung entsteht in A, nicht in B.
      const bauleitung = await einladen(a.bauleitung.cookie);
      expect(bauleitung.statusCode).toBe(201);
      const mitarbeiter = await einladen(a.mitarbeiter.cookie);
      expect(mitarbeiter.statusCode).toBe(403);
      const antworten = [bauleitung, mitarbeiter];
      for (const cookie of await gemischteCookies()) {
        const res = await einladen(cookie);
        expect(res.statusCode).toBe(401);
        antworten.push(res);
      }
      return antworten;
    },
    async kontrolle() {
      expect((await einladungMit(a.orgId, neueEmail))?.orgId).toBe(a.orgId);
    },
  },

  // 400 statt 404/403: Die Antwort ist absichtlich dieselbe wie bei einem
  // unbekannten Token. Ein eigener Code verriete, dass es den Token in einer
  // anderen Organisation gibt.
  'POST /api/einladungen/einloesen': {
    async angriff() {
      const antworten: Antwort[] = [];
      for (const { cookie } of [a.bauleitung, a.mitarbeiter]) {
        const fremd = await einloesen(b.einladung.token, cookie);
        const unbekannt = await einloesen(
          randomBytes(32).toString('base64url'),
          cookie,
        );
        expect(fremd.statusCode).toBe(400);
        expect(fremd.json()).toEqual({ fehler: 'Einladung ist nicht gültig' });
        expect([fremd.statusCode, fremd.body]).toEqual([
          unbekannt.statusCode,
          unbekannt.body,
        ]);
        expect(fremd.cookies).toEqual([]);
        antworten.push(fremd);
      }
      return antworten;
    },
    // Derselbe Token gelingt ohne Sitzung: Abgelehnt wurde oben die
    // Organisation, nicht der Token.
    async kontrolle() {
      const res = await einloesen(b.einladung.token);
      expect(res.statusCode).toBe(201);
    },
  },
};

function einloesen(token: string, cookie?: string) {
  return anfrage(cookie, {
    method: 'POST',
    url: '/api/einladungen/einloesen',
    payload: { token, name: 'Neue Person', passwort },
  });
}

// Routen ohne Daten einer Organisation, jeweils mit Begründung.
const ohneMandantenbezug: Record<string, string> = {
  'GET /health': 'nur Status der Datenbankverbindung',
  'HEAD /health': 'nur Status der Datenbankverbindung',
  'POST /api/anmeldung': 'erzeugt die Sitzung erst',
  'POST /api/abmeldung': 'löscht nur das eigene Cookie, ohne Datenbank',
};

beforeAll(async () => {
  await app.ready();
  a = await anlegen('A');
  b = await anlegen('B');
});

afterAll(async () => {
  await app.close();
  for (const orgId of orgIds) {
    await withOrg(owner.db, orgId, async (tx) => {
      await tx.delete(einladung).where(eq(einladung.orgId, orgId));
      await tx.delete(benutzer).where(eq(benutzer.orgId, orgId));
    });
  }
  if (orgIds.length) {
    await owner.db.delete(organisation).where(inArray(organisation.id, orgIds));
  }
  await Promise.all([appDb.close(), owner.close()]);
});

describe('Isolation je Route (R-4.3): Sitzung A gegen Daten von B', () => {
  it.each(Object.entries(isolationsfaelle))('%s', async (_, fall) => {
    const vorher = await bestand(b.orgId);
    const antworten = await fall.angriff();
    expect(antworten.length).toBeGreaterThan(0);
    for (const res of antworten) erwarteKeineDatenVonB(res);
    expect(await bestand(b.orgId)).toEqual(vorher);
    await fall.kontrolle();
  });
});

describe('Sicherungsnetz', () => {
  const eingetragen = [
    ...Object.keys(isolationsfaelle),
    ...Object.keys(ohneMandantenbezug),
  ];

  it('jede registrierte Route ist eingetragen', () => {
    // Schützt davor, dass der Hook nichts meldet und der Test leer besteht.
    expect(registriert).toContain('GET /health');
    const fehlend = registriert.filter((r) => !eingetragen.includes(r));
    expect(
      fehlend,
      `Route ohne Eintrag in isolation.db.test.ts: ${fehlend.join(', ')}`,
    ).toEqual([]);
  });

  it('jeder Eintrag gehört zu einer registrierten Route', () => {
    expect(eingetragen.filter((r) => !registriert.includes(r))).toEqual([]);
  });

  it('keine Route steht in beiden Listen', () => {
    expect(new Set(eingetragen).size).toBe(eingetragen.length);
  });
});
