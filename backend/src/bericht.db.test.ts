// Datenbanktests gegen die echte PostgreSQL für das Datenmodell aus AP-C:
// Fremdschlüssel je Organisation, RLS, Rollen, Status, Rechte, Prüfregeln.
// Die Anwendung verbindet sich als tagesbericht_app, aufgeräumt wird als
// Migrationsrolle.
import { randomUUID } from 'node:crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { parseEnv, postgresUrl } from './config.js';
import { createDb, withOrg, type Tx } from './db.js';
import { APP_ROLE } from './roles.js';
import {
  auditEintrag,
  auftraggeber,
  benutzer,
  berichtBehinderung,
  berichtBehinderungAktiv,
  berichtGeraet,
  berichtGeraetAktiv,
  berichtMaterial,
  berichtMaterialAktiv,
  berichtStunde,
  berichtStundeAktiv,
  geraet,
  mitarbeiter,
  organisation,
  projekt,
  tagesbericht,
  type Rolle,
} from './schema.js';
import { berichteLoeschen, berichtTabellen } from './test-bericht.js';

const env = parseEnv(
  z.object({
    DATABASE_URL: postgresUrl('DATABASE_URL'),
    DATABASE_MIGRATION_URL: postgresUrl('DATABASE_MIGRATION_URL'),
  }),
);

const app = createDb(env.DATABASE_URL);
const owner = createDb(env.DATABASE_MIGRATION_URL);

interface Person {
  orgId: string;
  id: string;
}

interface Org {
  orgId: string;
  bauleitung: Person;
  m1: Person;
  m2: Person;
  auftraggeberId: string;
  projektId: string;
  mitarbeiterId: string;
  geraetId: string;
  /** Entwurf von m1 mit je einer Zeile. */
  bericht1: Bericht;
  /** Entwurf von m2 mit je einer Zeile. */
  bericht2: Bericht;
}

interface Bericht {
  id: string;
  stundeId: string;
  geraetId: string;
  materialId: string;
  behinderungId: string;
}

let a: Org;
let b: Org;

/** Führt die Arbeit als diese Person aus, auf dem Weg der Anwendung. */
function als<T>(person: Person, work: (tx: Tx) => Promise<T>) {
  return withOrg(app.db, person.orgId, work, person.id);
}

interface PgFehler {
  code?: string;
  message: string;
  constraint_name?: string;
}

// Drizzle verpackt Datenbankfehler; der Fehler von PostgreSQL steht in cause.
async function fehlerVon(p: Promise<unknown>): Promise<PgFehler> {
  try {
    await p;
  } catch (e) {
    return ((e as { cause?: unknown }).cause ?? e) as PgFehler;
  }
  throw new Error('Erwarteter Datenbankfehler blieb aus');
}

const RLS = { code: '42501', message: expect.stringMatching(/row-level/) };
const KEIN_RECHT = {
  code: '42501',
  message: expect.stringMatching(/permission denied/),
};
const FREMDSCHLUESSEL = '23503';
const PRUEFREGEL = '23514';
const EINGEFROREN = 'TB001';

async function neueId(): Promise<string> {
  const [row] = await app.db.execute<{ id: string }>(
    sql`select uuidv7() as id`,
  );
  return row!.id;
}

async function person(
  orgId: string,
  rolle: Rolle,
  aktiv = true,
): Promise<Person> {
  const [row] = await withOrg(app.db, orgId, (tx) =>
    tx
      .insert(benutzer)
      .values({
        orgId,
        email: `${randomUUID()}@bericht.example`,
        name: rolle,
        rolle,
        aktiv,
      })
      .returning(),
  );
  return { orgId, id: row!.id };
}

type Stammdaten = Pick<
  Org,
  'auftraggeberId' | 'projektId' | 'mitarbeiterId' | 'geraetId'
>;

function zeilen(orgId: string, tagesberichtId: string, s: Stammdaten) {
  return {
    stunde: {
      orgId,
      tagesberichtId,
      mitarbeiterId: s.mitarbeiterId,
      taetigkeit: 'Schalung',
      stunden: '8',
    },
    geraet: { orgId, tagesberichtId, geraetId: s.geraetId, stunden: '2.5' },
    material: {
      orgId,
      tagesberichtId,
      bezeichnung: 'Beton',
      menge: '3.5',
      einheit: 'm3',
    },
    behinderung: {
      orgId,
      tagesberichtId,
      art: 'wetter' as const,
      ausfallstunden: '1.5',
      betroffenePersonen: 4,
      beschreibung: 'Starkregen',
    },
  };
}

async function berichtMitZeilen(p: Person, s: Stammdaten): Promise<Bericht> {
  return als(p, async (tx) => {
    const [kopf] = await tx
      .insert(tagesbericht)
      .values({
        orgId: p.orgId,
        projektId: s.projektId,
        berichtsdatum: '2026-11-30',
        erfasstVon: p.id,
      })
      .returning();
    const z = zeilen(p.orgId, kopf!.id, s);
    const [st] = await tx.insert(berichtStunde).values(z.stunde).returning();
    const [ge] = await tx.insert(berichtGeraet).values(z.geraet).returning();
    const [ma] = await tx
      .insert(berichtMaterial)
      .values(z.material)
      .returning();
    const [be] = await tx
      .insert(berichtBehinderung)
      .values(z.behinderung)
      .returning();
    return {
      id: kopf!.id,
      stundeId: st!.id,
      geraetId: ge!.id,
      materialId: ma!.id,
      behinderungId: be!.id,
    };
  });
}

function freigeben(p: Person, id: string) {
  return als(p, (tx) =>
    tx
      .update(tagesbericht)
      .set({ status: 'freigegeben' })
      .where(eq(tagesbericht.id, id))
      .returning(),
  );
}

async function anlegen(name: string): Promise<Org> {
  const [org] = await owner.db
    .insert(organisation)
    .values({ name: `Bericht-Test ${name} ${randomUUID()}` })
    .returning();
  const orgId = org!.id;
  const bauleitung = await person(orgId, 'bauleitung');
  const m1 = await person(orgId, 'mitarbeiter');
  const m2 = await person(orgId, 'mitarbeiter');
  const stamm = await als(bauleitung, async (tx) => {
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
      .values({ orgId, kennung: 'G1', bezeichnung: 'Bagger' })
      .returning();
    return {
      auftraggeberId: ag!.id,
      projektId: pr!.id,
      mitarbeiterId: mi!.id,
      geraetId: ge!.id,
    };
  });
  const bericht1 = await berichtMitZeilen(m1, stamm);
  const bericht2 = await berichtMitZeilen(m2, stamm);
  for (const p of [bauleitung, m1, m2]) {
    await als(p, (tx) =>
      tx.insert(auditEintrag).values({
        orgId,
        entitaet: 'tagesbericht',
        entitaetId: bericht1.id,
        aktion: 'anlegen',
        benutzerId: p.id,
      }),
    );
  }
  return { orgId, bauleitung, m1, m2, ...stamm, bericht1, bericht2 };
}

beforeAll(async () => {
  a = await anlegen('a');
  b = await anlegen('b');
});

afterAll(async () => {
  const orgs = [a, b].filter(Boolean);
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
  await Promise.all([app.close(), owner.close()]);
});

describe('Primärschlüssel (UUIDv7, vom Client vorgebbar)', () => {
  it('übernimmt eine vorgegebene UUIDv7, lehnt UUIDv4 ab', async () => {
    const id = await neueId();
    const [row] = await als(a.bauleitung, (tx) =>
      tx
        .insert(geraet)
        .values({ id, orgId: a.orgId, kennung: 'G2', bezeichnung: 'Kran' })
        .returning(),
    );
    expect(row!.id).toBe(id);
    const fehler = await fehlerVon(
      als(a.bauleitung, (tx) =>
        tx.insert(geraet).values({
          id: randomUUID(),
          orgId: a.orgId,
          kennung: 'G3',
          bezeichnung: 'Kran',
        }),
      ),
    );
    expect(fehler).toMatchObject({
      code: PRUEFREGEL,
      constraint_name: 'geraet_id_uuidv7',
    });
  });

  it('prüft jede neue Tabelle auf UUIDv7 und setzt uuidv7() als Default', async () => {
    const rows = await app.db.execute<{ relname: string }>(sql`
      select c.relname from pg_constraint k join pg_class c on c.oid = k.conrelid
      join pg_attrdef d on d.adrelid = c.oid
      join pg_attribute t on t.attrelid = c.oid and t.attnum = d.adnum and t.attname = 'id'
      where k.conname = c.relname || '_id_uuidv7'
        and pg_get_expr(d.adbin, d.adrelid) = 'uuidv7()'
      order by 1`);
    expect(rows.map((r) => r.relname)).toEqual(
      Object.keys(berichtTabellen).sort(),
    );
  });
});

describe('Fremdschlüssel zeigen nie über Organisationen hinweg', () => {
  type Verweis = (o: Org) => Promise<unknown>;
  const bauleitungFuegtEin = (auftraggeberId: string) =>
    als(a.bauleitung, (tx) =>
      tx.insert(projekt).values({
        orgId: a.orgId,
        nummer: 'x',
        name: 'x',
        auftraggeberId,
      }),
    );
  const berichtFuer = (projektId: string) =>
    als(a.m1, (tx) =>
      tx.insert(tagesbericht).values({
        orgId: a.orgId,
        projektId,
        berichtsdatum: '2026-11-30',
        erfasstVon: a.m1.id,
      }),
    );
  const stundeFuer = (mitarbeiterId: string) =>
    als(a.m1, (tx) =>
      tx.insert(berichtStunde).values({
        ...zeilen(a.orgId, a.bericht1.id, a).stunde,
        mitarbeiterId,
      }),
    );
  const geraetFuer = (geraetId: string) =>
    als(a.m1, (tx) =>
      tx.insert(berichtGeraet).values({
        ...zeilen(a.orgId, a.bericht1.id, a).geraet,
        geraetId,
      }),
    );

  it.each([
    [
      'Auftraggeber',
      'projekt_auftraggeber_fk',
      bauleitungFuegtEin,
      (o) => o.auftraggeberId,
    ],
    ['Projekt', 'tagesbericht_projekt_fk', berichtFuer, (o) => o.projektId],
    [
      'Mitarbeiter',
      'bericht_stunde_mitarbeiter_fk',
      stundeFuer,
      (o) => o.mitarbeiterId,
    ],
    ['Gerät', 'bericht_geraet_geraet_fk', geraetFuer, (o) => o.geraetId],
  ] as [
    string,
    string,
    (id: string) => Promise<unknown>,
    (o: Org) => string,
  ][])(
    'A kann keinen Verweis auf B anlegen: %s',
    async (_, constraint, einfuegen, idVon) => {
      const fremd = await fehlerVon(einfuegen(idVon(b)));
      expect(fremd).toMatchObject({
        code: FREMDSCHLUESSEL,
        constraint_name: constraint,
      });
      // Dieselbe Antwort wie bei einer erfundenen ID: B wird nicht verraten.
      const erfunden = await fehlerVon(einfuegen(await neueId()));
      expect([fremd.code, fremd.message]).toEqual([
        erfunden.code,
        erfunden.message,
      ]);
      // Positivkontrolle: mit der eigenen ID gelingt derselbe Aufruf.
      await expect(einfuegen(idVon(a))).resolves.toBeDefined();
    },
  );

  it.each([
    [
      'Projekt',
      (o) =>
        als(a.m1, (tx) =>
          tx
            .update(tagesbericht)
            .set({ projektId: o.projektId })
            .where(eq(tagesbericht.id, a.bericht1.id)),
        ),
    ],
    [
      'Mitarbeiter',
      (o) =>
        als(a.m1, (tx) =>
          tx
            .update(berichtStunde)
            .set({ mitarbeiterId: o.mitarbeiterId })
            .where(eq(berichtStunde.id, a.bericht1.stundeId)),
        ),
    ],
  ] as [string, Verweis][])(
    'A kann keinen Verweis per UPDATE auf B umbiegen: %s',
    async (_, aendern) => {
      expect(await fehlerVon(aendern(b))).toMatchObject({
        code: FREMDSCHLUESSEL,
      });
      await expect(aendern(a)).resolves.toBeDefined();
    },
  );

  it('A kann keine Zeile in einen Bericht von B und keinen Audit-Eintrag im Namen von B anlegen', async () => {
    const z = zeilen(a.orgId, b.bericht1.id, a);
    for (const versuch of [
      (tx: Tx) => tx.insert(berichtStunde).values(z.stunde),
      (tx: Tx) => tx.insert(berichtGeraet).values(z.geraet),
      (tx: Tx) => tx.insert(berichtMaterial).values(z.material),
      (tx: Tx) => tx.insert(berichtBehinderung).values(z.behinderung),
      (tx: Tx) =>
        tx.insert(auditEintrag).values({
          orgId: a.orgId,
          entitaet: 'tagesbericht',
          entitaetId: a.bericht1.id,
          aktion: 'x',
          benutzerId: b.m1.id,
        }),
    ]) {
      expect(await fehlerVon(als(a.m1, versuch))).toMatchObject(RLS);
    }
  });

  // Gilt auch für künftige Tabellen.
  it('jeder Fremdschlüssel zwischen Tabellen mit org_id bindet org_id an org_id', async () => {
    const rows = await app.db.execute<{ name: string; gebunden: boolean }>(sql`
      select k.conname as name, exists (
        select 1 from unnest(k.conkey, k.confkey) as s(von, nach)
        join pg_attribute v on v.attrelid = k.conrelid and v.attnum = s.von
        join pg_attribute n on n.attrelid = k.confrelid and n.attnum = s.nach
        where v.attname = 'org_id' and n.attname = 'org_id') as gebunden
      from pg_constraint k
      where k.contype = 'f' and k.connamespace = 'public'::regnamespace
        and exists (select 1 from pg_attribute t
                    where t.attrelid = k.confrelid and t.attname = 'org_id')`);
    expect(rows.length).toBeGreaterThanOrEqual(10);
    expect(rows.filter((r) => !r.gebunden).map((r) => r.name)).toEqual([]);
  });
});

describe('Row-Level-Security je Organisation', () => {
  it('jede Tabelle im Schema public hat org_id, ENABLE und FORCE (außer organisation)', async () => {
    const rows = await app.db.execute<{ relname: string; ok: boolean }>(sql`
      select c.relname, c.relrowsecurity and c.relforcerowsecurity
        and exists (select 1 from pg_attribute t
                    where t.attrelid = c.oid and t.attname = 'org_id' and t.attnotnull) as ok
      from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
        and c.relname <> 'organisation'`);
    expect(rows.map((r) => r.relname)).toEqual(
      expect.arrayContaining(Object.keys(berichtTabellen)),
    );
    expect(rows.filter((r) => !r.ok).map((r) => r.relname)).toEqual([]);
  });

  it.each(Object.entries(berichtTabellen))(
    '%s: ohne Kontext leer, mit Kontext A nur Zeilen von A',
    async (_, tabelle) => {
      expect(await app.db.select().from(tabelle)).toEqual([]);
      const rows = await als(a.bauleitung, (tx) => tx.select().from(tabelle));
      expect(rows.length).toBeGreaterThan(0);
      expect(new Set(rows.map((r) => r.orgId))).toEqual(new Set([a.orgId]));
    },
  );

  // Auch die Sichten unterliegen der RLS (security_invoker).
  it.each([
    ['bericht_stunde_aktiv', berichtStundeAktiv],
    ['bericht_geraet_aktiv', berichtGeraetAktiv],
    ['bericht_material_aktiv', berichtMaterialAktiv],
    ['bericht_behinderung_aktiv', berichtBehinderungAktiv],
  ] as const)(
    '%s: ohne Kontext leer, sonst nur sichtbare Berichte',
    async (_, sicht) => {
      expect(await app.db.select().from(sicht)).toEqual([]);
      const rows = await als(a.m2, (tx) => tx.select().from(sicht));
      expect(rows.map((r) => r.tagesberichtId)).toEqual([a.bericht2.id]);
    },
  );

  it('A kann Zeilen von B nicht ändern', async () => {
    const anzahl = await als(a.bauleitung, async (tx) => [
      ...(await tx
        .update(projekt)
        .set({ name: 'fremd' })
        .where(eq(projekt.id, b.projektId))
        .returning()),
      ...(await tx
        .update(tagesbericht)
        .set({ bemerkung: 'fremd' })
        .where(eq(tagesbericht.id, b.bericht1.id))
        .returning()),
      ...(await tx
        .update(berichtStunde)
        .set({ taetigkeit: 'fremd' })
        .where(eq(berichtStunde.id, b.bericht1.stundeId))
        .returning()),
    ]);
    expect(anzahl).toEqual([]);
  });

  it('A kann keine Zeilen mit org_id von B anlegen', async () => {
    const fehler = await fehlerVon(
      als(a.bauleitung, (tx) =>
        tx.insert(geraet).values({
          orgId: b.orgId,
          kennung: 'x',
          bezeichnung: 'x',
        }),
      ),
    );
    expect(fehler).toMatchObject(RLS);
  });
});

describe('Rollen (R-3.1)', () => {
  async function sichtbar(p: Person) {
    return als(p, async (tx) => ({
      berichte: (await tx.select().from(tagesbericht)).map((r) => r.id),
      stunden: (await tx.select().from(berichtStunde)).map(
        (r) => r.tagesberichtId,
      ),
      geraete: (await tx.select().from(berichtGeraet)).map(
        (r) => r.tagesberichtId,
      ),
      material: (await tx.select().from(berichtMaterial)).map(
        (r) => r.tagesberichtId,
      ),
      behinderungen: (await tx.select().from(berichtBehinderung)).map(
        (r) => r.tagesberichtId,
      ),
    }));
  }

  it('Mitarbeiter A1 sieht keine Berichte und Zeilen von A2', async () => {
    const eins = await sichtbar(a.m1);
    for (const ids of Object.values(eins)) {
      expect(ids).toContain(a.bericht1.id);
      expect(ids).not.toContain(a.bericht2.id);
    }
    const zwei = await sichtbar(a.m2);
    for (const ids of Object.values(zwei)) {
      expect(ids).toEqual([a.bericht2.id]);
    }
  });

  it('Bauleitung liest alle Berichte und Zeilen der Organisation', async () => {
    for (const ids of Object.values(await sichtbar(a.bauleitung))) {
      expect(ids).toEqual(
        expect.arrayContaining([a.bericht1.id, a.bericht2.id]),
      );
      expect(ids).not.toContain(b.bericht1.id);
    }
  });

  it.each([
    ['Mitarbeiter A2', () => a.m2],
    ['Bauleitung', () => a.bauleitung],
  ])('%s ändert fremde Berichte und Zeilen nicht', async (_, wer) => {
    const p = wer();
    const geaendert = await als(p, async (tx) => [
      ...(await tx
        .update(tagesbericht)
        .set({ bemerkung: 'fremd' })
        .where(eq(tagesbericht.id, a.bericht1.id))
        .returning()),
      ...(await tx
        .update(berichtStunde)
        .set({ taetigkeit: 'fremd' })
        .where(eq(berichtStunde.id, a.bericht1.stundeId))
        .returning()),
      ...(await tx
        .update(berichtGeraet)
        .set({ stunden: '1' })
        .where(eq(berichtGeraet.id, a.bericht1.geraetId))
        .returning()),
      ...(await tx
        .update(berichtMaterial)
        .set({ menge: '1' })
        .where(eq(berichtMaterial.id, a.bericht1.materialId))
        .returning()),
      ...(await tx
        .update(berichtBehinderung)
        .set({ beschreibung: 'fremd' })
        .where(eq(berichtBehinderung.id, a.bericht1.behinderungId))
        .returning()),
    ]);
    expect(geaendert).toEqual([]);
    expect(await freigeben(p, a.bericht1.id)).toEqual([]);

    const z = zeilen(a.orgId, a.bericht1.id, a);
    for (const versuch of [
      (tx: Tx) => tx.insert(berichtStunde).values(z.stunde),
      (tx: Tx) => tx.insert(berichtGeraet).values(z.geraet),
      (tx: Tx) => tx.insert(berichtMaterial).values(z.material),
      (tx: Tx) => tx.insert(berichtBehinderung).values(z.behinderung),
    ]) {
      expect(await fehlerVon(als(p, versuch))).toMatchObject(RLS);
    }
  });

  it('erfasst_von lässt sich weder fälschen noch ändern', async () => {
    for (const p of [a.m1, a.bauleitung]) {
      const anlegen = await fehlerVon(
        als(p, (tx) =>
          tx.insert(tagesbericht).values({
            orgId: a.orgId,
            projektId: a.projektId,
            berichtsdatum: '2026-11-30',
            erfasstVon: a.m2.id,
          }),
        ),
      );
      expect(anlegen).toMatchObject(RLS);
    }
    const aendern = await fehlerVon(
      als(a.m1, (tx) =>
        tx
          .update(tagesbericht)
          .set({ erfasstVon: a.m2.id })
          .where(eq(tagesbericht.id, a.bericht1.id)),
      ),
    );
    expect(aendern).toMatchObject(KEIN_RECHT);
  });

  it('eine Zeile lässt sich nicht in einen anderen Bericht verschieben', async () => {
    const fehler = await fehlerVon(
      als(a.m1, (tx) =>
        tx
          .update(berichtStunde)
          .set({ tagesberichtId: a.bericht2.id })
          .where(eq(berichtStunde.id, a.bericht1.stundeId)),
      ),
    );
    expect(fehler).toMatchObject(KEIN_RECHT);
  });

  it('Mitarbeiter und Bauleitung bearbeiten eigene Berichte (Positivkontrolle)', async () => {
    for (const p of [a.m1, a.bauleitung]) {
      const bericht = await berichtMitZeilen(p, a);
      const rows = await als(p, async (tx) => [
        ...(await tx
          .update(tagesbericht)
          .set({ bemerkung: 'eigene' })
          .where(eq(tagesbericht.id, bericht.id))
          .returning()),
        ...(await tx
          .update(berichtStunde)
          .set({ taetigkeit: 'eigene' })
          .where(eq(berichtStunde.id, bericht.stundeId))
          .returning()),
      ]);
      expect(rows).toHaveLength(2);
    }
  });

  it.each([
    ['ohne Benutzerkontext', async () => ({ orgId: a.orgId, id: '' })],
    [
      'Benutzer einer anderen Organisation',
      async () => ({ orgId: a.orgId, id: b.bauleitung.id }),
    ],
    ['deaktivierte Bauleitung', () => person(a.orgId, 'bauleitung', false)],
  ])('kein Zugriff: %s', async (_, wer) => {
    const p = await wer();
    for (const ids of Object.values(await sichtbar(p))) expect(ids).toEqual([]);
    // Ohne gültigen Benutzer auch keine Stammdaten schreiben.
    expect(
      await fehlerVon(
        als(p, (tx) =>
          tx.insert(auftraggeber).values({ orgId: a.orgId, name: 'x' }),
        ),
      ),
    ).toMatchObject(RLS);
  });

  type Schreiben = (tx: Tx) => Promise<unknown[]>;
  const stammdaten: [
    'auftraggeber' | 'projekt' | 'mitarbeiter' | 'geraet',
    Schreiben,
    Schreiben,
  ][] = [
    [
      'auftraggeber',
      (tx: Tx) =>
        tx
          .insert(auftraggeber)
          .values({ orgId: a.orgId, name: 'x' })
          .returning(),
      (tx: Tx) =>
        tx
          .update(auftraggeber)
          .set({ name: 'y' })
          .where(eq(auftraggeber.id, a.auftraggeberId))
          .returning(),
    ],
    [
      'projekt',
      (tx: Tx) =>
        tx
          .insert(projekt)
          .values({ orgId: a.orgId, nummer: 'x', name: 'x' })
          .returning(),
      (tx: Tx) =>
        tx
          .update(projekt)
          .set({ name: 'y' })
          .where(eq(projekt.id, a.projektId))
          .returning(),
    ],
    [
      'mitarbeiter',
      (tx: Tx) =>
        tx
          .insert(mitarbeiter)
          .values({ orgId: a.orgId, personalnummer: 'x', name: 'x' })
          .returning(),
      (tx: Tx) =>
        tx
          .update(mitarbeiter)
          .set({ name: 'y' })
          .where(eq(mitarbeiter.id, a.mitarbeiterId))
          .returning(),
    ],
    [
      'geraet',
      (tx: Tx) =>
        tx
          .insert(geraet)
          .values({ orgId: a.orgId, kennung: 'x', bezeichnung: 'x' })
          .returning(),
      (tx: Tx) =>
        tx
          .update(geraet)
          .set({ bezeichnung: 'y' })
          .where(eq(geraet.id, a.geraetId))
          .returning(),
    ],
  ];

  it.each(stammdaten)(
    'Stammdaten %s: Mitarbeiter lesen, nur die Bauleitung schreibt',
    async (name, einfuegen, aendern) => {
      const tabelle = berichtTabellen[name];
      expect(
        await als(a.m1, (tx) => tx.select().from(tabelle)),
      ).not.toHaveLength(0);
      expect(await fehlerVon(als(a.m1, (tx) => einfuegen(tx)))).toMatchObject(
        RLS,
      );
      expect(await als(a.m1, (tx) => aendern(tx))).toEqual([]);
      expect(await als(a.bauleitung, (tx) => einfuegen(tx))).toHaveLength(1);
      expect(await als(a.bauleitung, (tx) => aendern(tx))).toHaveLength(1);
    },
  );
});

describe('Status (R-5.1)', () => {
  it('entwurf → freigegeben gelingt, die Datenbank setzt freigegeben_am', async () => {
    const { id } = await berichtMitZeilen(a.m1, a);
    const [row] = await freigeben(a.m1, id);
    expect(row!.status).toBe('freigegeben');
    expect(row!.freigegebenAm).toBeInstanceOf(Date);
  });

  it.each(['freigegeben', 'storniert'] as const)(
    'ein neuer Bericht kann nicht mit Status %s beginnen',
    async (status) => {
      const fehler = await fehlerVon(
        als(a.m1, (tx) =>
          tx.insert(tagesbericht).values({
            orgId: a.orgId,
            projektId: a.projektId,
            berichtsdatum: '2026-11-30',
            erfasstVon: a.m1.id,
            status,
            freigegebenAm: new Date(),
          }),
        ),
      );
      expect(fehler.code).toBe(EINGEFROREN);
    },
  );

  it('entwurf → storniert ist nicht erlaubt', async () => {
    const { id } = await berichtMitZeilen(a.m1, a);
    const fehler = await fehlerVon(
      als(a.m1, (tx) =>
        tx
          .update(tagesbericht)
          .set({ status: 'storniert' })
          .where(eq(tagesbericht.id, id)),
      ),
    );
    expect(fehler.code).toBe(EINGEFROREN);
  });

  it('freigegeben_am und erstellt_am darf die Anwendung nicht ändern', async () => {
    for (const werte of [
      { freigegebenAm: new Date() },
      { erstelltAm: new Date() },
    ]) {
      const fehler = await fehlerVon(
        als(a.m1, (tx) =>
          tx
            .update(tagesbericht)
            .set(werte)
            .where(eq(tagesbericht.id, a.bericht1.id)),
        ),
      );
      expect(fehler).toMatchObject(KEIN_RECHT);
    }
  });

  it('nach der Freigabe sind Bericht und Zeilen eingefroren', async () => {
    for (const p of [a.m1, a.bauleitung]) {
      const x = await berichtMitZeilen(p, a);
      expect(await freigeben(p, x.id)).toHaveLength(1);
      const z = zeilen(a.orgId, x.id, a);
      const kopf =
        (werte: Partial<typeof tagesbericht.$inferInsert>) => (tx: Tx) =>
          tx.update(tagesbericht).set(werte).where(eq(tagesbericht.id, x.id));
      const versuche: ((tx: Tx) => Promise<unknown>)[] = [
        kopf({ bemerkung: 'nachträglich' }),
        kopf({ status: 'entwurf' }),
        kopf({ status: 'freigegeben' }),
        kopf({ status: 'storniert' }),
        (tx) => tx.insert(berichtStunde).values(z.stunde),
        (tx) => tx.insert(berichtGeraet).values(z.geraet),
        (tx) => tx.insert(berichtMaterial).values(z.material),
        (tx) => tx.insert(berichtBehinderung).values(z.behinderung),
        (tx) =>
          tx
            .update(berichtStunde)
            .set({ stunden: '1' })
            .where(eq(berichtStunde.id, x.stundeId)),
        (tx) =>
          tx
            .update(berichtGeraet)
            .set({ stunden: '1' })
            .where(eq(berichtGeraet.id, x.geraetId)),
        (tx) =>
          tx
            .update(berichtMaterial)
            .set({ menge: '1' })
            .where(eq(berichtMaterial.id, x.materialId)),
        (tx) =>
          tx
            .update(berichtBehinderung)
            .set({ art: 'sonstiges' })
            .where(eq(berichtBehinderung.id, x.behinderungId)),
        (tx) =>
          tx
            .update(berichtStunde)
            .set({ entferntAm: new Date() })
            .where(eq(berichtStunde.id, x.stundeId)),
      ];
      for (const versuch of versuche) {
        expect((await fehlerVon(als(p, versuch))).code).toBe(EINGEFROREN);
      }
    }
  });

  it('eine Zeile gelangt auch bei gleichzeitiger Freigabe nicht hinein', async () => {
    const { id } = await berichtMitZeilen(a.m1, a);
    let einfuegen: Promise<PgFehler> | undefined;
    let fertig = false;
    await als(a.m1, async (tx) => {
      await tx
        .update(tagesbericht)
        .set({ status: 'freigegeben' })
        .where(eq(tagesbericht.id, id));
      einfuegen = fehlerVon(
        als(a.m1, (tx2) =>
          tx2.insert(berichtStunde).values(zeilen(a.orgId, id, a).stunde),
        ),
      ).finally(() => {
        fertig = true;
      });
      // Wartet, solange die Freigabe nicht abgeschlossen ist.
      await new Promise((r) => setTimeout(r, 300));
      expect(fertig).toBe(false);
    });
    expect((await einfuegen!).code).toBe(EINGEFROREN);
  });
});

describe('Zeilen im Entwurf entfernen (R-5.5)', () => {
  it('markiert statt zu löschen; Sichten und Summen lassen die Zeile aus', async () => {
    const x = await berichtMitZeilen(a.m1, a);
    const summe = () =>
      als(a.m1, async (tx) => {
        const [row] = await tx
          .select({
            stunden: sql<string>`coalesce(sum(${berichtBehinderungAktiv.ausfallstunden}), 0)`,
          })
          .from(berichtBehinderungAktiv)
          .where(eq(berichtBehinderungAktiv.tagesberichtId, x.id));
        return Number(row!.stunden);
      });
    expect(await summe()).toBe(1.5);

    const entferntAm = new Date();
    await als(a.m1, async (tx) => {
      await tx
        .update(berichtStunde)
        .set({ entferntAm })
        .where(eq(berichtStunde.id, x.stundeId));
      await tx
        .update(berichtGeraet)
        .set({ entferntAm })
        .where(eq(berichtGeraet.id, x.geraetId));
      await tx
        .update(berichtMaterial)
        .set({ entferntAm })
        .where(eq(berichtMaterial.id, x.materialId));
      await tx
        .update(berichtBehinderung)
        .set({ entferntAm })
        .where(eq(berichtBehinderung.id, x.behinderungId));
    });

    expect(await summe()).toBe(0);
    await als(a.m1, async (tx) => {
      for (const [tabelle, sicht] of [
        [berichtStunde, berichtStundeAktiv],
        [berichtGeraet, berichtGeraetAktiv],
        [berichtMaterial, berichtMaterialAktiv],
        [berichtBehinderung, berichtBehinderungAktiv],
      ] as const) {
        expect(
          await tx.select().from(sicht).where(eq(sicht.tagesberichtId, x.id)),
        ).toEqual([]);
        const rows = await tx
          .select()
          .from(tabelle)
          .where(eq(tabelle.tagesberichtId, x.id));
        expect(rows.map((r) => r.entferntAm)).toEqual([entferntAm]);
      }
    });
  });
});

describe('audit_eintrag (NF-10)', () => {
  const eintrag = (p: Person) => ({
    orgId: a.orgId,
    entitaet: 'tagesbericht',
    entitaetId: a.bericht1.id,
    aktion: 'aendern',
    benutzerId: p.id,
    nutzdatenJson: { feld: 'bemerkung' },
  });

  it('nur im eigenen Namen und ohne Rückdatieren', async () => {
    await expect(
      als(a.m1, (tx) => tx.insert(auditEintrag).values(eintrag(a.m1))),
    ).resolves.toBeDefined();
    for (const werte of [
      eintrag(a.m2),
      { ...eintrag(a.m1), zeitpunkt: new Date('2020-01-01') },
    ]) {
      expect(
        await fehlerVon(
          als(a.m1, (tx) => tx.insert(auditEintrag).values(werte)),
        ),
      ).toMatchObject(RLS);
    }
  });

  it('Mitarbeiter sehen nur eigene Einträge, die Bauleitung alle', async () => {
    const von = async (p: Person) =>
      new Set(
        (await als(p, (tx) => tx.select().from(auditEintrag))).map(
          (r) => r.benutzerId,
        ),
      );
    expect(await von(a.m2)).toEqual(new Set([a.m2.id]));
    expect(await von(a.bauleitung)).toEqual(
      new Set([a.m1.id, a.m2.id, a.bauleitung.id]),
    );
  });

  it('ist für die Anwendung nicht änderbar', async () => {
    for (const p of [a.m1, a.bauleitung]) {
      const fehler = await fehlerVon(
        als(p, (tx) => tx.update(auditEintrag).set({ aktion: 'x' })),
      );
      expect(fehler).toMatchObject(KEIN_RECHT);
    }
  });
});

describe('Rechte der Anwendung (R-5.5)', () => {
  it('kein DELETE und kein TRUNCATE, auf keiner Tabelle', async () => {
    const rows = await app.db.execute<{ relname: string }>(sql`
      select relname from pg_class
      where relnamespace = 'public'::regnamespace and relkind in ('r', 'v')
        and has_table_privilege(${APP_ROLE}, oid, 'DELETE, TRUNCATE')`);
    expect(rows.map((r) => r.relname)).toEqual([]);
  });

  it('auf audit_eintrag genau SELECT und INSERT', async () => {
    const rows = await app.db.execute<{ privilege_type: string }>(sql`
      select distinct privilege_type from information_schema.column_privileges
      where grantee = ${APP_ROLE} and table_name = 'audit_eintrag' order by 1`);
    expect(rows.map((r) => r.privilege_type)).toEqual(['INSERT', 'SELECT']);
  });

  it.each(Object.entries(berichtTabellen))(
    '%s: ein DELETE scheitert, auch für die Bauleitung',
    async (_, tabelle) => {
      const fehler = await fehlerVon(
        als(a.bauleitung, (tx) =>
          tx.delete(tabelle).where(eq(tabelle.orgId, a.orgId)),
        ),
      );
      expect(fehler).toMatchObject(KEIN_RECHT);
    },
  );
});

describe('Prüfregeln bericht_behinderung (F-16)', () => {
  const einfuegen = (werte: Record<string, unknown>) =>
    als(a.m1, (tx) =>
      tx
        .insert(berichtBehinderung)
        .values({
          ...zeilen(a.orgId, a.bericht1.id, a).behinderung,
          ...(werte as object),
        })
        .returning(),
    );

  it.each(['0.01', '0.25', '24'])(
    'ausfallstunden %s ist erlaubt',
    async (ausfallstunden) => {
      expect(await einfuegen({ ausfallstunden })).toHaveLength(1);
    },
  );

  it.each(['0', '-1', '0.001', '24.01', 'NaN'])(
    'ausfallstunden %s wird abgelehnt',
    async (ausfallstunden) => {
      expect(await fehlerVon(einfuegen({ ausfallstunden }))).toMatchObject({
        code: PRUEFREGEL,
        constraint_name: 'bericht_behinderung_ausfallstunden',
      });
    },
  );

  it.each([1, 250])('betroffene_personen %s ist erlaubt', async (n) => {
    expect(await einfuegen({ betroffenePersonen: n })).toHaveLength(1);
  });

  it.each([
    [0, PRUEFREGEL],
    [-3, PRUEFREGEL],
    [1.5, '22P02'],
    [null, '23502'],
    [undefined, '23502'],
  ])('betroffene_personen %s wird abgelehnt', async (n, code) => {
    expect((await fehlerVon(einfuegen({ betroffenePersonen: n }))).code).toBe(
      code,
    );
  });

  it.each(['wetter', 'leitungsfund', 'lieferung', 'genehmigung', 'sonstiges'])(
    'art %s ist erlaubt',
    async (art) => {
      expect(await einfuegen({ art })).toHaveLength(1);
    },
  );

  it.each([
    ['streik', '22P02'],
    ['', '22P02'],
    [null, '23502'],
  ])('art %s wird abgelehnt', async (art, code) => {
    expect((await fehlerVon(einfuegen({ art }))).code).toBe(code);
  });

  it.each([
    ['', PRUEFREGEL],
    [' \n\t', PRUEFREGEL],
    [null, '23502'],
  ])('beschreibung %j wird abgelehnt', async (beschreibung, code) => {
    expect((await fehlerVon(einfuegen({ beschreibung }))).code).toBe(code);
  });

  it('die Regeln gelten auch beim Ändern', async () => {
    const fehler = await fehlerVon(
      als(a.m1, (tx) =>
        tx
          .update(berichtBehinderung)
          .set({ ausfallstunden: '25' })
          .where(eq(berichtBehinderung.id, a.bericht1.behinderungId)),
      ),
    );
    expect(fehler.code).toBe(PRUEFREGEL);
  });
});
