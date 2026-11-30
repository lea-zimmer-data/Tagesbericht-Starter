// Einladung und Rollenprüfung gegen die echte PostgreSQL (F-02, R-3.1, R-4.3).
import { randomBytes, randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp } from './app.js';
import { SESSION_COOKIE } from './auth.js';
import { parseEnv, postgresUrl } from './config.js';
import { createDb, withOrg } from './db.js';
import { hashToken } from './einladung.js';
import { hashPassword } from './password.js';
import { benutzer, einladung, organisation, type Rolle } from './schema.js';

const env = parseEnv(
  z.object({
    DATABASE_URL: postgresUrl('DATABASE_URL'),
    DATABASE_MIGRATION_URL: postgresUrl('DATABASE_MIGRATION_URL'),
  }),
);

const appDb = createDb(env.DATABASE_URL);
const owner = createDb(env.DATABASE_MIGRATION_URL);

// Steuerbare Uhr: Die Anwendung liest nur diesen Wert.
const START = new Date('2026-12-01T08:00:00.000Z');
const TAG_MS = 24 * 3600 * 1000;
let jetzt = START;

const app = buildApp({
  checkDb: appDb.checkDb,
  api: {
    db: appDb.db,
    // Wegwerfschlüssel nur für diesen Testlauf.
    sessionKey: randomBytes(32).toString('hex'),
    secureCookie: true,
    now: () => jetzt,
  },
});

// Erfundenes Testpasswort, wird pro Lauf zufällig erzeugt.
const passwort = randomBytes(12).toString('base64url');
const suffix = randomUUID().slice(0, 8);
const UNGUELTIG = { fehler: 'Einladung ist nicht gültig' };

interface Org {
  orgId: string;
  bauleitung: string;
  bauleitungEmail: string;
  mitarbeiter: string;
}
let a: Org;
let b: Org;
const orgIds: string[] = [];

function neueEmail() {
  return `neu-${randomUUID()}@einladung.example`;
}

async function cookieVon(email: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/anmeldung',
    payload: { email, passwort },
  });
  return res.cookies.find((c) => c.name === SESSION_COOKIE)!.value;
}

async function anlegen(kurz: string): Promise<Org> {
  const [org] = await owner.db
    .insert(organisation)
    .values({ name: `Einladung-Test ${kurz} ${suffix}` })
    .returning();
  const orgId = org!.id;
  orgIds.push(orgId);
  const passwortHash = await hashPassword(passwort);
  const email = (rolle: Rolle) => `${rolle}-${suffix}@${kurz}.example`;
  await withOrg(appDb.db, orgId, (tx) =>
    tx.insert(benutzer).values(
      (['bauleitung', 'mitarbeiter'] as const).map((rolle) => ({
        orgId,
        email: email(rolle),
        name: `${rolle} ${kurz}`,
        rolle,
        passwortHash,
      })),
    ),
  );
  return {
    orgId,
    bauleitung: await cookieVon(email('bauleitung')),
    bauleitungEmail: email('bauleitung'),
    mitarbeiter: await cookieVon(email('mitarbeiter')),
  };
}

function einladen(cookie: string | undefined, payload: object) {
  return app.inject({
    method: 'POST',
    url: '/api/einladungen',
    cookies: cookie ? { [SESSION_COOKIE]: cookie } : {},
    payload,
  });
}

function einloesen(token: string, extra: object = {}, cookie?: string) {
  return app.inject({
    method: 'POST',
    url: '/api/einladungen/einloesen',
    cookies: cookie ? { [SESSION_COOKIE]: cookie } : {},
    payload: { token, name: 'Neue Person', passwort, ...extra },
  });
}

async function neueEinladung(
  org: Org,
  email = neueEmail(),
  rolle: Rolle = 'mitarbeiter',
) {
  const res = await einladen(org.bauleitung, { email, rolle });
  expect(res.statusCode).toBe(201);
  return { email, token: res.json().token as string };
}

function benutzerMit(orgId: string, email: string) {
  return withOrg(appDb.db, orgId, (tx) =>
    tx.select().from(benutzer).where(eq(benutzer.email, email)),
  );
}

async function zeileZu(orgId: string, token: string) {
  const [row] = await withOrg(appDb.db, orgId, (tx) =>
    tx
      .select()
      .from(einladung)
      .where(eq(einladung.tokenHash, hashToken(token))),
  );
  return row;
}

beforeAll(async () => {
  a = await anlegen('ea');
  b = await anlegen('eb');
});

beforeEach(() => {
  jetzt = START;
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

describe('POST /api/einladungen', () => {
  it('lehnt ohne Sitzung ab (401)', async () => {
    const res = await einladen(undefined, {
      email: neueEmail(),
      rolle: 'mitarbeiter',
    });
    expect(res.statusCode).toBe(401);
  });

  it('lehnt Mitarbeiter ab (403) und legt nichts an', async () => {
    const email = neueEmail();
    const res = await einladen(a.mitarbeiter, { email, rolle: 'mitarbeiter' });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ fehler: 'Keine Berechtigung' });
    const rows = await withOrg(appDb.db, a.orgId, (tx) =>
      tx.select().from(einladung).where(eq(einladung.email, email)),
    );
    expect(rows).toEqual([]);
  });

  it('wirkt sofort, wenn der Bauleitung die Rolle entzogen wird', async () => {
    const tmp = await anlegen('ec');
    await withOrg(appDb.db, tmp.orgId, (tx) =>
      tx
        .update(benutzer)
        .set({ rolle: 'mitarbeiter' })
        .where(eq(benutzer.email, tmp.bauleitungEmail)),
    );
    const res = await einladen(tmp.bauleitung, {
      email: neueEmail(),
      rolle: 'mitarbeiter',
    });
    expect(res.statusCode).toBe(403);
  });

  it('liefert der Bauleitung den Token einmal; gespeichert ist nur der Hash', async () => {
    const email = neueEmail();
    const res = await einladen(a.bauleitung, { email, rolle: 'bauleitung' });
    expect(res.statusCode).toBe(201);
    const { token, ...rest } = res.json();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const gueltigBis = new Date(START.getTime() + 7 * TAG_MS);
    expect(rest).toEqual({
      email,
      rolle: 'bauleitung',
      gueltigBis: gueltigBis.toISOString(),
    });

    const row = await zeileZu(a.orgId, token);
    expect(row).toMatchObject({
      orgId: a.orgId,
      email,
      rolle: 'bauleitung',
      tokenHash: hashToken(token),
      gueltigBis,
      eingeloestAm: null,
    });
    expect(JSON.stringify(row)).not.toContain(token);
  });

  it.each([
    ['keine E-Mail', { email: 'keine-email', rolle: 'mitarbeiter' }],
    ['unbekannte Rolle', { email: 'x@y.example', rolle: 'betreiber' }],
    ['leerer Inhalt', {}],
  ])('lehnt ungültige Eingaben ab: %s (400)', async (_, payload) => {
    expect((await einladen(a.bauleitung, payload)).statusCode).toBe(400);
  });

  it('nimmt die Organisation aus der Sitzung, nicht aus dem Inhalt', async () => {
    const res = await einladen(a.bauleitung, {
      email: neueEmail(),
      rolle: 'mitarbeiter',
      orgId: b.orgId,
      org_id: b.orgId,
    });
    const { token } = res.json();
    expect((await zeileZu(a.orgId, token))?.orgId).toBe(a.orgId);
    expect(await zeileZu(b.orgId, token)).toBeUndefined();
  });
});

describe('POST /api/einladungen/einloesen', () => {
  it('gelingt einmal: Benutzer in derselben org_id, Argon2id, Anmeldung möglich', async () => {
    const { email, token } = await neueEinladung(a);
    const res = await einloesen(token);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ email });

    const [user] = await benutzerMit(a.orgId, email);
    expect(user).toMatchObject({
      orgId: a.orgId,
      name: 'Neue Person',
      rolle: 'mitarbeiter',
      aktiv: true,
    });
    expect(user!.passwortHash).toMatch(/^\$argon2id\$/);
    expect((await zeileZu(a.orgId, token))?.eingeloestAm).toEqual(START);

    const anmeldung = await app.inject({
      method: 'POST',
      url: '/api/anmeldung',
      payload: { email, passwort },
    });
    expect(anmeldung.statusCode).toBe(200);
    expect(anmeldung.json().organisation.name).toContain('Einladung-Test ea');
  });

  it('übernimmt die Rolle aus der Einladung, nicht aus dem Inhalt', async () => {
    const { email, token } = await neueEinladung(a);
    await einloesen(token, { rolle: 'bauleitung', email: neueEmail() });
    const [user] = await benutzerMit(a.orgId, email);
    expect(user?.rolle).toBe('mitarbeiter');
  });

  it('schlägt beim zweiten Mal fehl und ändert nichts', async () => {
    const { email, token } = await neueEinladung(a);
    expect((await einloesen(token)).statusCode).toBe(201);
    const zweites = await einloesen(token, { name: 'Andere Person' });
    expect(zweites.statusCode).toBe(400);
    expect(zweites.json()).toEqual(UNGUELTIG);
    const users = await benutzerMit(a.orgId, email);
    expect(users.map((u) => u.name)).toEqual(['Neue Person']);
  });

  // Ohne diesen Fall würde allein der eindeutige E-Mail-Index das zweite
  // Einlösen verhindern und eine fehlende Prüfung von eingeloest_am verdecken.
  it('schlägt auch fehl, wenn die E-Mail inzwischen wieder frei ist', async () => {
    const { email, token } = await neueEinladung(a);
    expect((await einloesen(token)).statusCode).toBe(201);
    await withOrg(appDb.db, a.orgId, (tx) =>
      tx
        .update(benutzer)
        .set({ email: neueEmail() })
        .where(eq(benutzer.email, email)),
    );
    jetzt = new Date(START.getTime() + TAG_MS);
    const res = await einloesen(token);
    expect([res.statusCode, res.body]).toEqual([
      400,
      JSON.stringify(UNGUELTIG),
    ]);
    expect(await benutzerMit(a.orgId, email)).toEqual([]);
    expect((await zeileZu(a.orgId, token))?.eingeloestAm).toEqual(START);
  });

  it('gelingt bei zwei gleichzeitigen Versuchen genau einmal', async () => {
    const { email, token } = await neueEinladung(a);
    const codes = (await Promise.all([einloesen(token), einloesen(token)])).map(
      (r) => r.statusCode,
    );
    expect(codes.sort()).toEqual([201, 400]);
    expect(await benutzerMit(a.orgId, email)).toHaveLength(1);
  });

  it('gelingt bis kurz vor Ablauf der 7 Tage', async () => {
    const { token } = await neueEinladung(a);
    jetzt = new Date(START.getTime() + 7 * TAG_MS - 1);
    expect((await einloesen(token)).statusCode).toBe(201);
  });

  it.each([
    ['genau bei Ablauf', 0],
    ['einen Tag nach Ablauf', TAG_MS],
  ])('lehnt ein abgelaufenes Token ab: %s', async (_, zusatz) => {
    const { email, token } = await neueEinladung(a);
    jetzt = new Date(START.getTime() + 7 * TAG_MS + zusatz);
    const res = await einloesen(token);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual(UNGUELTIG);
    expect(await benutzerMit(a.orgId, email)).toEqual([]);
    expect((await zeileZu(a.orgId, token))?.eingeloestAm).toBeNull();
  });

  it('antwortet bei eingelöst, abgelaufen und unbekannt gleich', async () => {
    const eingeloest = await neueEinladung(a);
    const abgelaufen = await neueEinladung(a);
    await einloesen(eingeloest.token);
    const r1 = await einloesen(eingeloest.token);
    jetzt = new Date(START.getTime() + 8 * TAG_MS);
    const r2 = await einloesen(abgelaufen.token);
    const r3 = await einloesen(randomBytes(32).toString('base64url'));
    for (const r of [r1, r2, r3]) {
      expect([r.statusCode, r.body]).toEqual([400, JSON.stringify(UNGUELTIG)]);
      expect(r.cookies).toEqual([]);
    }
  });

  // undefined fällt bei der JSON-Umwandlung weg: Das Feld fehlt ganz.
  it.each([
    ['fehlt', undefined],
    ['leer', ''],
    ['nur Leerzeichen', '   '],
    ['201 Zeichen', 'x'.repeat(201)],
    ['Steuerzeichen', 'a\u0000b'],
    ['keine Zeichenkette', 42],
  ])(
    'verlangt einen Namen: %s (400), Einladung bleibt offen',
    async (_, name) => {
      const { email, token } = await neueEinladung(a);
      const res = await einloesen(token, { name });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({
        fehler: 'Name angeben (höchstens 200 Zeichen)',
      });
      expect(await benutzerMit(a.orgId, email)).toEqual([]);
      expect((await zeileZu(a.orgId, token))?.eingeloestAm).toBeNull();
      expect((await einloesen(token)).statusCode).toBe(201);
    },
  );

  it('speichert den Namen ohne Leerzeichen am Rand in benutzer.name', async () => {
    const { email, token } = await neueEinladung(a);
    const res = await einloesen(token, { name: '  Tilda Öztürk-Brandt ' });
    expect(res.statusCode).toBe(201);
    const [user] = await benutzerMit(a.orgId, email);
    expect(user?.name).toBe('Tilda Öztürk-Brandt');
  });

  it('meldet einen fehlenden Namen auch bei unbekanntem Token gleich', async () => {
    const { token } = await neueEinladung(a);
    const bekannt = await einloesen(token, { name: '' });
    const unbekannt = await einloesen('unbekannt', { name: '' });
    expect([unbekannt.statusCode, unbekannt.body]).toEqual([
      bekannt.statusCode,
      bekannt.body,
    ]);
  });

  it('lehnt ein kurzes Passwort ab (400)', async () => {
    const { email, token } = await neueEinladung(a);
    const res = await einloesen(token, { passwort: 'zu-kurz' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      fehler: 'Passwort mit mindestens 12 Zeichen angeben',
    });
    expect(await benutzerMit(a.orgId, email)).toEqual([]);
  });
});

describe('Mandantentrennung', () => {
  it('Organisation B sieht und ändert die Einladung von A nicht', async () => {
    const { token } = await neueEinladung(a);
    expect(await zeileZu(a.orgId, token)).toBeDefined();
    expect(await zeileZu(b.orgId, token)).toBeUndefined();
    const geaendert = await withOrg(appDb.db, b.orgId, (tx) =>
      tx
        .update(einladung)
        .set({ eingeloestAm: START })
        .where(
          and(
            eq(einladung.tokenHash, hashToken(token)),
            eq(einladung.orgId, a.orgId),
          ),
        )
        .returning(),
    );
    expect(geaendert).toEqual([]);
    expect((await zeileZu(a.orgId, token))?.eingeloestAm).toBeNull();
  });

  it('lässt sich mit einer Sitzung von B nicht einlösen', async () => {
    const { email, token } = await neueEinladung(a);
    for (const cookie of [b.bauleitung, b.mitarbeiter]) {
      const res = await einloesen(token, {}, cookie);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual(UNGUELTIG);
    }
    expect(await benutzerMit(a.orgId, email)).toEqual([]);
    expect(await benutzerMit(b.orgId, email)).toEqual([]);
    expect((await zeileZu(a.orgId, token))?.eingeloestAm).toBeNull();
  });

  it('führt immer in die einladende Organisation, auch mit fremder orgId im Inhalt', async () => {
    const { email, token } = await neueEinladung(a);
    const res = await einloesen(token, { orgId: b.orgId, org_id: b.orgId });
    expect(res.statusCode).toBe(201);
    expect(await benutzerMit(b.orgId, email)).toEqual([]);
    expect((await benutzerMit(a.orgId, email))[0]?.orgId).toBe(a.orgId);
  });
});

describe('E-Mail schon in einer anderen Organisation vergeben', () => {
  it('verrät das weder beim Einladen noch beim Einlösen', async () => {
    // Großschreibung: Die Eindeutigkeit gilt ohne Groß- und Kleinschreibung.
    const email = b.bauleitungEmail.toUpperCase();
    const vergeben = await einladen(a.bauleitung, {
      email,
      rolle: 'mitarbeiter',
    });
    const frei = await einladen(a.bauleitung, {
      email: neueEmail(),
      rolle: 'mitarbeiter',
    });
    expect(vergeben.statusCode).toBe(frei.statusCode);
    expect(Object.keys(vergeben.json())).toEqual(Object.keys(frei.json()));

    const { token } = vergeben.json();
    const res = await einloesen(token);
    expect([res.statusCode, res.body]).toEqual([
      400,
      JSON.stringify(UNGUELTIG),
    ]);
    // Zurückgerollt: kein Benutzer in A, Einladung weiter offen, B unverändert.
    expect(await benutzerMit(a.orgId, email)).toEqual([]);
    expect((await zeileZu(a.orgId, token))?.eingeloestAm).toBeNull();
    const [unveraendert] = await benutzerMit(b.orgId, b.bauleitungEmail);
    expect(unveraendert?.name).toBe('bauleitung eb');
  });
});
