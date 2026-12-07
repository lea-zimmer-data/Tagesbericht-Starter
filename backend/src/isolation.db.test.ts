// Mandanten-Isolationstest je API-Route (R-4.3) gegen die echte PostgreSQL.
// Mit der Sitzung von Organisation A wird jede Route gegen Daten von
// Organisation B benutzt. Das Sicherungsnetz am Ende verlangt für jede
// registrierte Route einen Eintrag. Neue Route eintragen: siehe README.
import { randomBytes, randomUUID } from 'node:crypto';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp } from './app.js';
import { SESSION_COOKIE } from './auth.js';
import { parseEnv, postgresUrl } from './config.js';
import { createDb, withOrg, type Tx } from './db.js';
import { hashToken } from './einladung.js';
import { hashPassword } from './password.js';
import {
  auditEintrag,
  auftraggeber,
  benutzer,
  berichtBehinderung,
  berichtGeraet,
  berichtMaterial,
  berichtStunde,
  einladung,
  geraet,
  mitarbeiter,
  organisation,
  projekt,
  tagesbericht,
  type Rolle,
} from './schema.js';
import { berichteLoeschen, berichtTabellen } from './test-bericht.js';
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

interface ApIds {
  auftraggeber: string;
  projekt: string;
  mitarbeiter: string;
  geraet: string;
  bericht: string;
  stunde: string;
  berichtGeraet: string;
  material: string;
  behinderung: string;
  audit: string;
}

interface Org {
  orgId: string;
  name: string;
  bauleitung: Person;
  mitarbeiter: Person;
  /** Offene Einladung dieser Organisation. */
  einladung: { id: string; email: string; token: string };
  /** IDs je einer Zeile in jeder Tabelle aus AP-C. */
  ap: ApIds;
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
    ap: await berichtAnlegen(orgId, bauleitung.id),
  };
}

/** Je eine Zeile in jeder Tabelle aus AP-C, angelegt als Bauleitung. */
function berichtAnlegen(orgId: string, benutzerId: string): Promise<ApIds> {
  return withOrg(
    appDb.db,
    orgId,
    async (tx) => {
      const [ag] = await tx
        .insert(auftraggeber)
        .values({ orgId, name: 'Auftraggeber' })
        .returning();
      const [pr] = await tx
        .insert(projekt)
        .values({ orgId, nummer: '1', name: 'Bau', auftraggeberId: ag!.id })
        .returning();
      const [mi] = await tx
        .insert(mitarbeiter)
        .values({ orgId, personalnummer: '1', name: 'Person' })
        .returning();
      const [ge] = await tx
        .insert(geraet)
        .values({ orgId, kennung: '1', bezeichnung: 'Bagger' })
        .returning();
      const [be] = await tx
        .insert(tagesbericht)
        .values({
          orgId,
          projektId: pr!.id,
          berichtsdatum: '2026-11-30',
          erfasstVon: benutzerId,
        })
        .returning();
      const zeile = { orgId, tagesberichtId: be!.id };
      const [st] = await tx
        .insert(berichtStunde)
        .values({
          ...zeile,
          mitarbeiterId: mi!.id,
          taetigkeit: 'Schalung',
          stunden: '8',
        })
        .returning();
      const [bg] = await tx
        .insert(berichtGeraet)
        .values({ ...zeile, geraetId: ge!.id, stunden: '2' })
        .returning();
      const [ma] = await tx
        .insert(berichtMaterial)
        .values({ ...zeile, bezeichnung: 'Beton', menge: '1', einheit: 'm3' })
        .returning();
      const [bb] = await tx
        .insert(berichtBehinderung)
        .values({
          ...zeile,
          art: 'wetter',
          ausfallstunden: '1',
          betroffenePersonen: 1,
          beschreibung: 'Starkregen',
        })
        .returning();
      const [au] = await tx
        .insert(auditEintrag)
        .values({
          orgId,
          entitaet: 'tagesbericht',
          entitaetId: be!.id,
          aktion: 'anlegen',
          benutzerId,
        })
        .returning();
      return {
        auftraggeber: ag!.id,
        projekt: pr!.id,
        mitarbeiter: mi!.id,
        geraet: ge!.id,
        bericht: be!.id,
        stunde: st!.id,
        berichtGeraet: bg!.id,
        material: ma!.id,
        behinderung: bb!.id,
        audit: au!.id,
      };
    },
    benutzerId,
  );
}

async function einladungMit(orgId: string, email: string) {
  const [row] = await withOrg(appDb.db, orgId, (tx) =>
    tx.select().from(einladung).where(eq(einladung.email, email)),
  );
  return row;
}

/**
 * Alle Zeilen einer Organisation, gelesen von der Migrationsrolle. Berichte sind
 * wegen FORCE nur im Kontext der Bauleitung vollständig sichtbar.
 */
function bestand({ orgId, bauleitung }: Org) {
  return withOrg(
    owner.db,
    orgId,
    async (tx) => ({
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
      ...(await berichtBestand(tx, orgId)),
    }),
    bauleitung.id,
  );
}

async function berichtBestand(tx: Tx, orgId: string) {
  const inhalt: Record<string, unknown[]> = {};
  for (const [name, tabelle] of Object.entries(berichtTabellen)) {
    inhalt[name] = await tx
      .select()
      .from(tabelle)
      .where(eq(tabelle.orgId, orgId))
      .orderBy(asc(tabelle.id));
    // Schützt davor, dass der Vergleich leer besteht.
    expect(inhalt[name], name).not.toHaveLength(0);
  }
  return inhalt;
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
    ...Object.values(b.ap),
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

function auswahlFall(method: 'GET' | 'HEAD'): Isolationsfall {
  const url = '/api/auswahl';
  return {
    async angriff() {
      const antworten: Antwort[] = [];
      for (const { cookie } of [a.bauleitung, a.mitarbeiter]) {
        // Adressiert keinen Datensatz: Fremde IDs werden ignoriert.
        const res = await anfrage(cookie, {
          method,
          url,
          query: { orgId: b.orgId, projektId: b.ap.projekt },
        });
        expect(res.statusCode).toBe(200);
        antworten.push(res);
      }
      for (const cookie of await gemischteCookies()) {
        const res = await anfrage(cookie, { method, url });
        expect(res.statusCode).toBe(401);
        antworten.push(res);
      }
      return antworten;
    },
    async kontrolle() {
      const res = await anfrage(b.bauleitung.cookie, { method, url });
      expect(res.statusCode).toBe(200);
      if (method === 'GET') expect(res.body).toContain(b.ap.projekt);
    },
  };
}

/** Wie ein unbekannter Bericht: 404 mit demselben Text. */
async function erwarteNichtGefunden(
  cookie: string,
  anfrageFuer: (id: string) => InjectOptions,
) {
  const fremd = await anfrage(cookie, anfrageFuer(b.ap.bericht));
  const unbekannt = await anfrage(cookie, anfrageFuer(await neueId()));
  expect(fremd.statusCode).toBe(404);
  expect([fremd.statusCode, fremd.body]).toEqual([
    unbekannt.statusCode,
    unbekannt.body,
  ]);
  return fremd;
}

async function neueId(): Promise<string> {
  const [row] = await appDb.db.execute<{ id: string }>(
    sql`select uuidv7() as id`,
  );
  return row!.id;
}

function berichtLesenFall(method: 'GET' | 'HEAD'): Isolationsfall {
  const lesen = (id: string) => ({ method, url: `/api/berichte/${id}` });
  return {
    async angriff() {
      const antworten: Antwort[] = [];
      for (const { cookie } of [a.bauleitung, a.mitarbeiter]) {
        antworten.push(await erwarteNichtGefunden(cookie, lesen));
      }
      for (const cookie of await gemischteCookies()) {
        const res = await anfrage(cookie, lesen(b.ap.bericht));
        expect(res.statusCode).toBe(401);
        antworten.push(res);
      }
      return antworten;
    },
    async kontrolle() {
      const res = await anfrage(b.bauleitung.cookie, lesen(b.ap.bericht));
      expect(res.statusCode).toBe(200);
    },
  };
}

function filterwerteFall(method: 'GET' | 'HEAD'): Isolationsfall {
  const url = '/api/berichtsfilter';
  return {
    async angriff() {
      const antworten: Antwort[] = [];
      for (const { cookie } of [a.bauleitung, a.mitarbeiter]) {
        // Adressiert keinen Datensatz: Fremde IDs werden ignoriert.
        const res = await anfrage(cookie, {
          method,
          url,
          query: { orgId: b.orgId, projektId: b.ap.projekt },
        });
        expect(res.statusCode).toBe(200);
        antworten.push(res);
      }
      for (const cookie of await gemischteCookies()) {
        const res = await anfrage(cookie, { method, url });
        expect(res.statusCode).toBe(401);
        antworten.push(res);
      }
      return antworten;
    },
    async kontrolle() {
      const res = await anfrage(b.bauleitung.cookie, { method, url });
      expect(res.statusCode).toBe(200);
      if (method === 'GET') {
        expect(res.body).toContain(b.ap.projekt);
        expect(res.body).toContain(b.ap.mitarbeiter);
      }
    },
  };
}

function berichtslisteFall(method: 'GET' | 'HEAD'): Isolationsfall {
  const url = '/api/berichte';
  const liste = (cookie: string, query: Record<string, string>) =>
    anfrage(cookie, { method, url, query });
  return {
    // Fremde IDs im Filter: 200 mit leerer Liste wie bei einer unbekannten ID.
    async angriff() {
      const antworten: Antwort[] = [];
      for (const { cookie } of [a.bauleitung, a.mitarbeiter]) {
        const anfragen: Record<string, string>[] = [
          {},
          { orgId: b.orgId, org_id: b.orgId, erfasstVon: b.bauleitung.id },
          { nach: `2100-01-01_${b.ap.bericht}` },
        ];
        for (const query of anfragen) {
          const res = await liste(cookie, query);
          expect(res.statusCode).toBe(200);
          antworten.push(res);
        }
        for (const [name, wert] of [
          ['projektId', b.ap.projekt],
          ['mitarbeiterId', b.ap.mitarbeiter],
        ] as const) {
          const fremd = await liste(cookie, { [name]: wert });
          const unbekannt = await liste(cookie, { [name]: await neueId() });
          expect(fremd.statusCode).toBe(200);
          expect(fremd.body).toBe(unbekannt.body);
          if (method === 'GET') {
            expect(fremd.json()).toEqual({ berichte: [], weiter: null });
          }
          antworten.push(fremd);
        }
      }
      for (const cookie of await gemischteCookies()) {
        const res = await liste(cookie, {});
        expect(res.statusCode).toBe(401);
        antworten.push(res);
      }
      return antworten;
    },
    async kontrolle() {
      const res = await liste(b.bauleitung.cookie, {
        projektId: b.ap.projekt,
        mitarbeiterId: b.ap.mitarbeiter,
      });
      expect(res.statusCode).toBe(200);
      if (method === 'GET') expect(res.body).toContain(b.ap.bericht);
    },
  };
}

function auswertungFall(method: 'GET' | 'HEAD'): Isolationsfall {
  const url = '/api/behinderungen';
  const auswertung = (cookie: string, query: Record<string, string>) =>
    anfrage(cookie, { method, url, query });
  return {
    // Fremde IDs im Filter: 200 mit leerer Auswertung wie bei einer
    // unbekannten ID.
    async angriff() {
      const antworten: Antwort[] = [];
      for (const { cookie } of [a.bauleitung, a.mitarbeiter]) {
        const ohne = await auswertung(cookie, {
          orgId: b.orgId,
          org_id: b.orgId,
          berichtId: b.ap.bericht,
        });
        expect(ohne.statusCode).toBe(200);
        antworten.push(ohne);
        const fremd = await auswertung(cookie, { projektId: b.ap.projekt });
        const unbekannt = await auswertung(cookie, {
          projektId: await neueId(),
        });
        expect(fremd.statusCode).toBe(200);
        expect(fremd.body).toBe(unbekannt.body);
        antworten.push(fremd);
      }
      for (const cookie of await gemischteCookies()) {
        const res = await auswertung(cookie, {});
        expect(res.statusCode).toBe(401);
        antworten.push(res);
      }
      return antworten;
    },
    // Die Behinderung von B steht in einem Entwurf; freigegeben wird sie erst
    // durch die Kontrolle von POST /api/berichte/:id/freigabe. Hier genügt,
    // dass B die eigene Auswertung abrufen kann.
    async kontrolle() {
      const res = await auswertung(b.bauleitung.cookie, {
        projektId: b.ap.projekt,
      });
      expect(res.statusCode).toBe(200);
    },
  };
}

const neueEmail = `neu-${randomUUID()}@isolation.example`;

// Jede Route, die Daten einer Organisation liest oder schreibt. Adressiert sie
// einen Datensatz, gilt 404 oder 403; Abweichungen stehen begründet am Fall.
const isolationsfaelle: Record<string, Isolationsfall> = {
  'GET /api/sitzung': sitzungFall('GET'),
  'HEAD /api/sitzung': sitzungFall('HEAD'),

  'GET /api/auswahl': auswahlFall('GET'),
  'HEAD /api/auswahl': auswahlFall('HEAD'),
  'GET /api/berichtsfilter': filterwerteFall('GET'),
  'HEAD /api/berichtsfilter': filterwerteFall('HEAD'),
  'GET /api/behinderungen': auswertungFall('GET'),
  'HEAD /api/behinderungen': auswertungFall('HEAD'),
  'GET /api/berichte': berichtslisteFall('GET'),
  'HEAD /api/berichte': berichtslisteFall('HEAD'),
  'GET /api/berichte/:id': berichtLesenFall('GET'),
  'HEAD /api/berichte/:id': berichtLesenFall('HEAD'),

  // Fremde ID im Pfad: 404. Fremde ID im Body: 400 wie bei einer unbekannten ID,
  // denn der eigene Bericht ist nicht das, was fehlt.
  'PUT /api/berichte/:id': {
    async angriff() {
      const antworten: Antwort[] = [];
      const speichern = (cookie: string, id: string, payload: object) =>
        anfrage(cookie, {
          method: 'PUT',
          url: `/api/berichte/${id}`,
          payload,
        });
      for (const { cookie } of [a.bauleitung, a.mitarbeiter]) {
        const body = {
          projektId: a.ap.projekt,
          berichtsdatum: '2026-11-30',
          orgId: b.orgId,
          org_id: b.orgId,
          erfasstVon: b.bauleitung.id,
        };
        const pfad = await speichern(cookie, b.ap.bericht, body);
        expect(pfad.statusCode).toBe(404);
        expect(pfad.json()).toEqual({ fehler: 'Bericht nicht gefunden' });
        antworten.push(pfad);

        // Verweise auf B: dieselbe Antwort wie bei einer unbekannten ID.
        const unbekannt = await neueId();
        const stunde = { taetigkeit: 'x', stunden: 1 };
        const mitVerweis = async (ids: {
          projekt?: string;
          mitarbeiter?: string;
          geraet?: string;
        }) => ({
          ...body,
          projektId: ids.projekt ?? a.ap.projekt,
          stunden: ids.mitarbeiter
            ? [
                {
                  ...stunde,
                  id: await neueId(),
                  mitarbeiterId: ids.mitarbeiter,
                },
              ]
            : [],
          geraete: ids.geraet
            ? [{ id: await neueId(), geraetId: ids.geraet, stunden: 1 }]
            : [],
        });
        for (const art of ['projekt', 'mitarbeiter', 'geraet'] as const) {
          const [fremd, erfunden] = [
            await speichern(
              cookie,
              await neueId(),
              await mitVerweis({ [art]: b.ap[art] }),
            ),
            await speichern(
              cookie,
              await neueId(),
              await mitVerweis({ [art]: unbekannt }),
            ),
          ];
          expect(fremd.statusCode).toBe(400);
          expect(fremd.body).toBe(erfunden.body);
          antworten.push(fremd);
        }

        // Zeilen-IDs von B: nicht übernehmen, nicht ändern, nicht entfernen.
        for (const zeilen of [
          {
            stunden: [
              { ...stunde, id: b.ap.stunde, mitarbeiterId: a.ap.mitarbeiter },
            ],
          },
          {
            geraete: [
              { id: b.ap.berichtGeraet, geraetId: a.ap.geraet, stunden: 1 },
            ],
          },
          {
            material: [
              { id: b.ap.material, bezeichnung: 'x', menge: 1, einheit: 'x' },
            ],
          },
          {
            behinderungen: [
              {
                id: b.ap.behinderung,
                art: 'sonstiges',
                ausfallstunden: 1,
                betroffenePersonen: 1,
                beschreibung: 'x',
              },
            ],
          },
        ]) {
          const res = await speichern(cookie, await neueId(), {
            ...body,
            ...zeilen,
          });
          expect(res.statusCode).toBe(400);
          antworten.push(res);
        }
        // Fremde IDs unter entfernt treffen nichts; der eigene Bericht entsteht.
        const entfernt = await speichern(cookie, await neueId(), {
          ...body,
          entfernt: [b.ap.stunde, b.ap.behinderung, b.ap.bericht],
        });
        expect(entfernt.statusCode).toBe(201);
        antworten.push(entfernt);
      }
      for (const cookie of await gemischteCookies()) {
        const res = await speichern(cookie, b.ap.bericht, {
          projektId: b.ap.projekt,
          berichtsdatum: '2026-11-30',
        });
        expect(res.statusCode).toBe(401);
        antworten.push(res);
      }
      return antworten;
    },
    async kontrolle() {
      const res = await anfrage(b.bauleitung.cookie, {
        method: 'PUT',
        url: `/api/berichte/${b.ap.bericht}`,
        payload: {
          projektId: b.ap.projekt,
          berichtsdatum: '2026-11-30',
          bemerkung: 'von B',
        },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().bemerkung).toBe('von B');
    },
  },

  // Nach PUT: Die Kontrolle gibt den Bericht von B frei.
  'POST /api/berichte/:id/freigabe': {
    async angriff() {
      const freigeben = (id: string): InjectOptions => ({
        method: 'POST',
        url: `/api/berichte/${id}/freigabe`,
        payload: { id: b.ap.bericht, orgId: b.orgId },
      });
      const antworten: Antwort[] = [];
      for (const { cookie } of [a.bauleitung, a.mitarbeiter]) {
        antworten.push(await erwarteNichtGefunden(cookie, freigeben));
      }
      for (const cookie of await gemischteCookies()) {
        const res = await anfrage(cookie, freigeben(b.ap.bericht));
        expect(res.statusCode).toBe(401);
        antworten.push(res);
      }
      // Fremde ID im Body: Es zählt nur der Pfad, der eigene Bericht.
      const eigener = await anfrage(
        a.bauleitung.cookie,
        freigeben(a.ap.bericht),
      );
      expect(eigener.statusCode).toBe(200);
      antworten.push(eigener);
      return antworten;
    },
    async kontrolle() {
      const res = await anfrage(b.bauleitung.cookie, {
        method: 'POST',
        url: `/api/berichte/${b.ap.bericht}/freigabe`,
      });
      expect(res.statusCode).toBe(200);
    },
  },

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
  for (const org of [a, b].filter(Boolean)) {
    await berichteLoeschen(owner.db, org.orgId, org.bauleitung.id);
  }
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
    const vorher = await bestand(b);
    const antworten = await fall.angriff();
    expect(antworten.length).toBeGreaterThan(0);
    for (const res of antworten) erwarteKeineDatenVonB(res);
    expect(await bestand(b)).toEqual(vorher);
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
