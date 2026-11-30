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
  auditEintrag,
  benutzer,
  berichtBehinderung,
  berichtGeraet,
  berichtMaterial,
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

// --- Speichern ---

type Body = Record<string, unknown> & {
  stunden: Record<string, unknown>[];
  geraete: Record<string, unknown>[];
  material: Record<string, unknown>[];
  behinderungen: Record<string, unknown>[];
};

/** Vollständige Eingabe mit je einer Zeile. */
async function eingabe(o: Org, werte: Record<string, unknown> = {}) {
  return {
    projektId: o.projektId,
    berichtsdatum: '2026-11-30',
    wetterText: 'bewölkt',
    temperaturC: 4.5,
    bemerkung: 'alles ruhig',
    vorkommnisse: null,
    stunden: [
      {
        id: await neueId(),
        mitarbeiterId: o.mitarbeiterId,
        taetigkeit: 'Schalung',
        stunden: 7.5,
        zuschlagArt: null,
      },
    ],
    geraete: [{ id: await neueId(), geraetId: o.geraetId, stunden: 2 }],
    material: [
      { id: await neueId(), bezeichnung: 'Beton', menge: 3.5, einheit: 'm3' },
    ],
    behinderungen: [
      {
        id: await neueId(),
        art: 'wetter',
        ausfallstunden: 1.5,
        betroffenePersonen: 4,
        beschreibung: 'Starkregen',
      },
    ],
    ...werte,
  } as Body;
}

function speichern(p: Person, id: string, payload: unknown) {
  return anfrage(p, {
    method: 'PUT',
    url: `/api/berichte/${id}`,
    payload: payload as object,
  });
}

function freigeben(p: Person, id: string) {
  return anfrage(p, { method: 'POST', url: `/api/berichte/${id}/freigabe` });
}

async function neuerBericht(p: Person = a.m1, o: Org = a) {
  const id = await neueId();
  const body = await eingabe(o);
  const res = await speichern(p, id, body);
  expect(res.statusCode).toBe(201);
  return { id, body };
}

/** Alles zum Bericht, auch entfernte Zeilen, gelesen als Bauleitung. */
function bestand(o: Org, id: string) {
  return als(o.bauleitung, async (tx) => ({
    kopf: await tx.select().from(tagesbericht).where(eq(tagesbericht.id, id)),
    stunden: await tx
      .select()
      .from(berichtStunde)
      .where(eq(berichtStunde.tagesberichtId, id)),
    geraete: await tx
      .select()
      .from(berichtGeraet)
      .where(eq(berichtGeraet.tagesberichtId, id)),
    material: await tx
      .select()
      .from(berichtMaterial)
      .where(eq(berichtMaterial.tagesberichtId, id)),
    behinderungen: await tx
      .select()
      .from(berichtBehinderung)
      .where(eq(berichtBehinderung.tagesberichtId, id)),
    audit: await tx
      .select()
      .from(auditEintrag)
      .where(eq(auditEintrag.entitaetId, id))
      .orderBy(auditEintrag.zeitpunkt),
  }));
}

function anzahlen(x: Awaited<ReturnType<typeof bestand>>) {
  return Object.fromEntries(
    Object.entries(x).map(([name, rows]) => [name, rows.length]),
  );
}

const JE_EINE = {
  kopf: 1,
  stunden: 1,
  geraete: 1,
  material: 1,
  behinderungen: 1,
  audit: 1,
};

describe('Entwurf speichern', () => {
  it('legt den Bericht mit allen Zeilen und der ID des Clients an', async () => {
    const { id, body } = await neuerBericht();
    const { json } = await lesen(a.m1, id);
    const bericht = json();
    expect(bericht).toMatchObject({ ...body, id, status: 'entwurf' });
  });

  it('doppeltes Senden ändert nichts', async () => {
    const { id, body } = await neuerBericht();
    const vorher = await bestand(a, id);
    for (let i = 0; i < 2; i++) {
      const res = await speichern(a.m1, id, body);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject(body);
    }
    // Auch in anderer Schreibweise der IDs.
    const gross = await speichern(a.m1, id.toUpperCase(), {
      ...body,
      projektId: a.projektId.toUpperCase(),
    });
    expect(gross.statusCode).toBe(200);
    expect(await bestand(a, id)).toEqual(vorher);
    expect(anzahlen(vorher)).toEqual(JE_EINE);
  });

  it('gleichzeitiges Senden ergibt einen Bericht ohne doppelte Zeilen', async () => {
    for (let runde = 0; runde < 30; runde++) {
      const id = await neueId();
      const body = await eingabe(a);
      const antworten = await Promise.all(
        Array.from({ length: 8 }, () => speichern(a.m1, id, body)),
      );
      expect(antworten.map((r) => r.statusCode).sort()).toEqual([
        ...Array(7).fill(200),
        201,
      ]);
      expect(anzahlen(await bestand(a, id))).toEqual(JE_EINE);
    }
  }, 30_000);

  it('gleichzeitige verschiedene Änderungen verklemmen sich nicht', async () => {
    const { id, body } = await neuerBericht();
    const antworten = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        speichern(a.m1, id, {
          ...body,
          bemerkung: `Nr. ${i}`,
          stunden: [{ ...body.stunden[0], stunden: i + 1 }],
        }),
      ),
    );
    expect(antworten.map((r) => r.statusCode)).toEqual(Array(6).fill(200));
  });

  it('ändert Kopf und Zeilen, fügt hinzu und entfernt nur ausdrücklich', async () => {
    const { id, body } = await neuerBericht();
    const neu = { ...body.stunden[0], id: await neueId(), stunden: 1 };
    const res = await speichern(a.m1, id, {
      ...body,
      projektId: a.projekt2Id,
      bemerkung: 'geändert',
      stunden: [{ ...body.stunden[0], stunden: 8.25 }, neu],
      geraete: [], // weggelassen, nicht entfernt
      material: [],
      behinderungen: [],
      entfernt: [body.material[0]!.id, body.behinderungen[0]!.id],
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      projektId: a.projekt2Id,
      bemerkung: 'geändert',
      stunden: [{ stunden: 8.25 }, { stunden: 1 }],
      geraete: body.geraete,
      material: [],
      behinderungen: [],
    });
    // Markiert, nicht gelöscht.
    const x = await bestand(a, id);
    expect(x.material[0]!.entferntAm).toBeInstanceOf(Date);
    expect(x.behinderungen[0]!.entferntAm).toBeInstanceOf(Date);
    expect(x.geraete[0]!.entferntAm).toBeNull();
  });

  it('verspätetes Senden holt entfernte Zeilen nicht zurück', async () => {
    const { id, body } = await neuerBericht();
    await speichern(a.m1, id, {
      ...body,
      stunden: [],
      entfernt: [body.stunden[0]!.id],
    });
    const spaet = await speichern(a.m1, id, body);
    expect(spaet.statusCode).toBe(200);
    expect(spaet.json().stunden).toEqual([]);
    expect((await bestand(a, id)).stunden).toHaveLength(1);
  });

  it('andere Mitarbeiter und Organisationen bekommen 404, die Bauleitung 403', async () => {
    const { id, body } = await neuerBericht();
    const vorher = await bestand(a, id);
    const fremd = { ...body, bemerkung: 'fremd' };
    for (const [p, o] of [
      [a.m2, a],
      [b.m1, b],
      [b.bauleitung, b],
    ] as const) {
      const res = await speichern(p, id, await eingabe(o));
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ fehler: 'Bericht nicht gefunden' });
    }
    const bauleitung = await speichern(a.bauleitung, id, fremd);
    expect(bauleitung.statusCode).toBe(403);
    expect(await bestand(a, id)).toEqual(vorher);
  });

  it('lehnt Zeilen-IDs anderer Berichte ab, statt sie still zu verwerfen', async () => {
    const eigener = await neuerBericht();
    const vonM2 = await neuerBericht(a.m2);
    const vonB = await neuerBericht(b.m1, b);
    for (const quelle of [eigener, vonM2, vonB]) {
      for (const art of [
        'stunden',
        'geraete',
        'material',
        'behinderungen',
      ] as const) {
        const id = await neueId();
        const body = await eingabe(a);
        body[art] = [{ ...body[art][0], id: quelle.body[art][0]!.id }];
        const res = await speichern(a.m1, id, body);
        expect(res.statusCode).toBe(400);
        expect(res.json().fehler).toMatch(/1: ID ist bereits vergeben$/);
        // Alles zurückgerollt, auch das Audit.
        expect(new Set(Object.values(anzahlen(await bestand(a, id))))).toEqual(
          new Set([0]),
        );
      }
    }
  });

  it('entfernt keine Zeilen anderer Berichte', async () => {
    const vonM1 = await neuerBericht();
    const vonM2 = await neuerBericht(a.m2);
    const vonB = await neuerBericht(b.m1, b);
    const entfernt = [vonM2, vonB].flatMap(({ body }) => [
      body.stunden[0]!.id,
      body.behinderungen[0]!.id,
    ]);
    const vorher = [await bestand(a, vonM2.id), await bestand(b, vonB.id)];
    const res = await speichern(a.m1, vonM1.id, { ...vonM1.body, entfernt });
    expect(res.statusCode).toBe(200);
    expect([await bestand(a, vonM2.id), await bestand(b, vonB.id)]).toEqual(
      vorher,
    );
  });

  it('meldet Eingabefehler auf Deutsch und speichert nichts', async () => {
    const id = await neueId();
    const body = await eingabe(a);
    body.stunden = [{ ...body.stunden[0], stunden: 25, taetigkeit: '' }];
    const res = await speichern(a.m1, id, body);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      fehler: 'Stundenzeile 1: Tätigkeit angeben',
      felder: [
        {
          pfad: 'stunden.0.taetigkeit',
          meldung: 'Stundenzeile 1: Tätigkeit angeben',
        },
        {
          pfad: 'stunden.0.stunden',
          meldung:
            'Stundenzeile 1: Stunden müssen größer als 0 und höchstens 24 sein',
        },
      ],
    });
    expect((await lesen(a.m1, id)).statusCode).toBe(404);
  });

  it('verlangt UUIDv7 und einen Body', async () => {
    const body = await eingabe(a);
    for (const id of [randomUUID(), 'keine-uuid']) {
      const res = await speichern(a.m1, id, body);
      expect(res.statusCode).toBe(400);
      expect(res.json().fehler).toBe('ID ist keine gültige UUIDv7');
    }
    const ohne = await anfrage(a.m1, {
      method: 'PUT',
      url: `/api/berichte/${await neueId()}`,
    });
    expect(ohne.statusCode).toBe(400);
  });

  it('ignoriert orgId, erfasstVon und status im Body', async () => {
    const id = await neueId();
    const res = await speichern(a.m1, id, {
      ...(await eingabe(a)),
      orgId: b.orgId,
      erfasstVon: a.m2.id,
      status: 'freigegeben',
    });
    expect(res.statusCode).toBe(201);
    const [kopf] = (await bestand(a, id)).kopf;
    expect(kopf).toMatchObject({
      orgId: a.orgId,
      erfasstVon: a.m1.id,
      status: 'entwurf',
    });
  });
});

describe('Archivierte Projekte, deaktivierte Mitarbeiter und Geräte', () => {
  async function eigeneStammdaten() {
    const s = await als(a.bauleitung, async (tx) => ({
      projektId: await neuesProjekt(tx, a.orgId),
      mitarbeiterId: await neuerMitarbeiter(tx, a.orgId),
      geraetId: await neuesGeraet(tx, a.orgId),
    }));
    return {
      o: { ...a, ...s },
      abschalten: () =>
        als(a.bauleitung, async (tx) => {
          await archivieren(tx, s.projektId);
          await deaktivieren(tx, 'mitarbeiter', s.mitarbeiterId);
          await deaktivieren(tx, 'geraet', s.geraetId);
        }),
    };
  }

  const MELDUNGEN = [
    ['projektId', 'Projekt ist nicht wählbar'],
    ['mitarbeiterId', 'Stundenzeile 1: Mitarbeiter ist nicht wählbar'],
    ['geraetId', 'Gerätezeile 1: Gerät ist nicht wählbar'],
  ] as const;

  it.each(MELDUNGEN)(
    'neue Verwendung wird abgelehnt: %s',
    async (feld, meldung) => {
      const { o, abschalten } = await eigeneStammdaten();
      await abschalten();
      const id = await neueId();
      // Abgeschaltet, erfunden und fremd ergeben dieselbe Antwort.
      const antworten = [];
      for (const wert of [o[feld], await neueId(), b[feld]]) {
        const res = await speichern(
          a.m1,
          id,
          await eingabe({ ...a, [feld]: wert }),
        );
        expect(res.statusCode).toBe(400);
        expect(res.json().fehler).toBe(meldung);
        antworten.push(res.body);
      }
      expect(new Set(antworten).size).toBe(1);
      expect((await lesen(a.m1, id)).statusCode).toBe(404);
    },
  );

  it.each(MELDUNGEN)(
    'nachträglich in einen Entwurf: %s',
    async (feld, meldung) => {
      const { o, abschalten } = await eigeneStammdaten();
      await abschalten();
      const { id, body } = await neuerBericht();
      const neu = await eingabe({ ...a, [feld]: o[feld] });
      // Gleiche Zeilen-IDs: Der Verweis einer bestehenden Zeile ändert sich.
      neu.stunden[0]!.id = body.stunden[0]!.id;
      neu.geraete[0]!.id = body.geraete[0]!.id;
      const vorher = await bestand(a, id);
      const res = await speichern(a.m1, id, {
        ...neu,
        material: [],
        behinderungen: [],
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().fehler).toBe(meldung);
      expect(await bestand(a, id)).toEqual(vorher);
    },
  );

  it('älterer Entwurf: unveränderte Verweise bleiben speicherbar', async () => {
    const { o, abschalten } = await eigeneStammdaten();
    const { id, body } = await neuerBericht(a.m1, o);
    await abschalten();
    const res = await speichern(a.m1, id, {
      ...body,
      bemerkung: 'später ergänzt',
      stunden: [{ ...body.stunden[0], stunden: 6 }],
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      bemerkung: 'später ergänzt',
      projekt: { waehlbar: false },
      stunden: [{ stunden: 6, waehlbar: false }],
      geraete: [{ waehlbar: false }],
    });
    // Eine weitere Zeile mit derselben Person ist eine neue Verwendung.
    const weitere = await speichern(a.m1, id, {
      ...body,
      stunden: [...body.stunden, { ...body.stunden[0], id: await neueId() }],
    });
    expect(weitere.statusCode).toBe(400);
    expect(weitere.json().fehler).toBe(
      'Stundenzeile 2: Mitarbeiter ist nicht wählbar',
    );
  });

  it.each(MELDUNGEN)(
    'älterer Entwurf: Freigabe abgelehnt wegen %s',
    async (feld, meldung) => {
      const { o, abschalten } = await eigeneStammdaten();
      const alt = { ...a, [feld]: o[feld] };
      const { id, body } = await neuerBericht(a.m1, alt);
      await abschalten();
      const vorher = await bestand(a, id);
      const res = await freigeben(a.m1, id);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ fehler: meldung });
      expect(await bestand(a, id)).toEqual(vorher);

      // Ausweg: Verweis ersetzen, dann gelingt die Freigabe.
      const ersetzt = await speichern(a.m1, id, {
        ...body,
        projektId: a.projektId,
        stunden: [{ ...body.stunden[0], mitarbeiterId: a.mitarbeiterId }],
        geraete: [{ ...body.geraete[0], geraetId: a.geraetId }],
      });
      expect(ersetzt.statusCode).toBe(200);
      expect((await freigeben(a.m1, id)).statusCode).toBe(200);
    },
  );

  it('entfernte Zeilen hindern die Freigabe nicht', async () => {
    const { o, abschalten } = await eigeneStammdaten();
    const { id, body } = await neuerBericht(a.m1, {
      ...o,
      projektId: a.projektId,
    });
    await abschalten();
    await speichern(a.m1, id, {
      ...body,
      stunden: [],
      geraete: [],
      entfernt: [body.stunden[0]!.id, body.geraete[0]!.id],
    });
    expect((await freigeben(a.m1, id)).statusCode).toBe(200);
  });
});

describe('Freigeben', () => {
  it('durch den Erfasser; die Antwort zeigt den freigegebenen Bericht', async () => {
    const { id } = await neuerBericht();
    const res = await freigeben(a.m1, id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id, status: 'freigegeben' });
    expect(res.json().freigegebenAm).toEqual(expect.any(String));
    const { audit } = await bestand(a, id);
    expect(audit.map((e) => e.aktion)).toEqual(['angelegt', 'freigegeben']);
  });

  it('die Bauleitung gibt eigene Berichte frei, fremde nicht (403)', async () => {
    const eigener = await neuerBericht(a.bauleitung);
    expect((await freigeben(a.bauleitung, eigener.id)).statusCode).toBe(200);
    const fremder = await neuerBericht();
    const vorher = await bestand(a, fremder.id);
    expect((await freigeben(a.bauleitung, fremder.id)).statusCode).toBe(403);
    expect(await bestand(a, fremder.id)).toEqual(vorher);
  });

  it('404 für andere Mitarbeiter, andere Organisationen und unbekannte IDs', async () => {
    const { id } = await neuerBericht();
    const vorher = await bestand(a, id);
    for (const [p, ziel] of [
      [a.m2, id],
      [b.m1, id],
      [b.bauleitung, id],
      [a.m1, await neueId()],
      [a.m1, 'keine-uuid'],
    ] as const) {
      const res = await freigeben(p, ziel);
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ fehler: 'Bericht nicht gefunden' });
    }
    expect(await bestand(a, id)).toEqual(vorher);
  });

  it('nach der Freigabe liefert jeder Änderungsversuch 409', async () => {
    for (const p of [a.m1, a.bauleitung]) {
      const { id, body } = await neuerBericht(p);
      expect((await freigeben(p, id)).statusCode).toBe(200);
      const vorher = await bestand(a, id);
      const versuche: [string, unknown][] = [
        ['unverändert', body],
        ['Kopf', { ...body, bemerkung: 'nachträglich' }],
        ['anderes Projekt', { ...body, projektId: a.projekt2Id }],
        ['ungültiger Body', { stunden: 'x' }],
        ['leerer Body', {}],
      ];
      for (const art of [
        'stunden',
        'geraete',
        'material',
        'behinderungen',
      ] as const) {
        const zeile = body[art][0]!;
        versuche.push([
          `${art}: neue Zeile`,
          { ...body, [art]: [zeile, { ...zeile, id: await neueId() }] },
        ]);
        versuche.push([
          `${art}: entfernen`,
          { ...body, [art]: [], entfernt: [zeile.id] },
        ]);
      }
      versuche.push([
        'Zeile ändern',
        { ...body, stunden: [{ ...body.stunden[0], stunden: 1 }] },
      ]);
      // Auch die Bauleitung, die den Bericht eines anderen sieht.
      for (const wer of [p, a.bauleitung]) {
        for (const [name, payload] of versuche) {
          const res = await speichern(wer, id, payload);
          expect(res.statusCode, name).toBe(409);
          expect(res.json().fehler).toMatch(/freigegeben/);
        }
        expect((await freigeben(wer, id)).statusCode).toBe(409);
      }
      expect(await bestand(a, id)).toEqual(vorher);
      // Wer ihn nicht sieht, erfährt auch jetzt nichts.
      for (const [fremd, o] of [
        [a.m2, a],
        [b.m1, b],
      ] as const) {
        const res = await speichern(fremd, id, await eingabe(o));
        expect(res.statusCode).toBe(404);
        expect((await freigeben(fremd, id)).statusCode).toBe(404);
      }
    }
  });

  it.each(['Speichern', 'Freigeben'])(
    '%s wartet auf eine laufende Freigabe und liefert dann 409',
    async (was) => {
      const { id, body } = await neuerBericht();
      let antwort: ReturnType<typeof freigeben> | undefined;
      let fertig = false;
      await als(a.m1, async (tx) => {
        await tx
          .update(tagesbericht)
          .set({ status: 'freigegeben' })
          .where(eq(tagesbericht.id, id));
        antwort =
          was === 'Speichern'
            ? speichern(a.m1, id, {
                ...body,
                stunden: [
                  ...body.stunden,
                  { ...body.stunden[0], id: await neueId() },
                ],
              })
            : freigeben(a.m1, id);
        void antwort.then(() => {
          fertig = true;
        });
        await new Promise((r) => setTimeout(r, 300));
        expect(fertig).toBe(false);
      });
      expect((await antwort!).statusCode).toBe(409);
      const x = await bestand(a, id);
      expect(x.stunden).toHaveLength(1);
      expect(x.audit.map((e) => e.aktion)).toEqual(['angelegt']);
    },
  );

  it('gleichzeitiges Ändern und Freigeben umgeht die Regel nicht', async () => {
    for (let runde = 0; runde < 10; runde++) {
      const { id, body } = await neuerBericht();
      const [frei, ...aenderungen] = await Promise.all([
        freigeben(a.m1, id),
        ...Array.from({ length: 4 }, async (_, i) =>
          speichern(a.m1, id, {
            ...body,
            bemerkung: `Runde ${runde}.${i}`,
            behinderungen: [
              ...body.behinderungen,
              { ...body.behinderungen[0], id: await neueId() },
            ],
          }),
        ),
      ]);
      expect(frei.statusCode).toBe(200);
      for (const r of aenderungen) expect([200, 409]).toContain(r.statusCode);
      const erfolgreich = aenderungen.filter((r) => r.statusCode === 200);

      const x = await bestand(a, id);
      expect(x.kopf[0]!.status).toBe('freigegeben');
      // Jede gemeldete Änderung ist drin, keine abgelehnte. Die Freigabe ist der
      // letzte Schritt, und ihre Antwort zeigt schon den Endstand.
      expect(x.behinderungen).toHaveLength(1 + erfolgreich.length);
      expect(x.audit).toHaveLength(2 + erfolgreich.length);
      expect(frei.json().behinderungen).toHaveLength(1 + erfolgreich.length);
    }
  });

  it('doppeltes gleichzeitiges Freigeben: einmal 200, einmal 409', async () => {
    const { id } = await neuerBericht();
    const codes = await Promise.all([freigeben(a.m1, id), freigeben(a.m1, id)]);
    expect(codes.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await bestand(a, id)).audit).toHaveLength(2);
  });
});

describe('Audit (NF-10)', () => {
  it('schreibt je Änderung genau einen Eintrag mit Vorher und Nachher', async () => {
    const { id, body } = await neuerBericht();
    await speichern(a.m1, id, {
      ...body,
      bemerkung: 'neu',
      stunden: [{ ...body.stunden[0], stunden: 8 }],
      material: [],
      entfernt: [body.material[0]!.id],
    });
    const { audit } = await bestand(a, id);
    expect(audit.map((e) => [e.aktion, e.benutzerId, e.entitaet])).toEqual([
      ['angelegt', a.m1.id, 'tagesbericht'],
      ['geaendert', a.m1.id, 'tagesbericht'],
    ]);
    expect(audit[0]!.nutzdatenJson).toMatchObject({
      kopf: { projektId: a.projektId, bemerkung: 'alles ruhig' },
      zeilen: { behinderungen: { hinzugefuegt: [body.behinderungen[0]] } },
    });
    expect(audit[1]!.nutzdatenJson).toEqual({
      kopf: {
        vorher: { bemerkung: 'alles ruhig' },
        nachher: { bemerkung: 'neu' },
      },
      zeilen: {
        stunden: {
          hinzugefuegt: [],
          geaendert: [
            {
              id: body.stunden[0]!.id,
              vorher: { stunden: 7.5 },
              nachher: { stunden: 8 },
            },
          ],
          entfernt: [],
        },
        material: {
          hinzugefuegt: [],
          geaendert: [],
          entfernt: [body.material[0]!.id],
        },
      },
    });
  });
});
