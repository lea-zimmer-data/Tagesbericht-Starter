// Datenbanktests gegen die echte PostgreSQL: Mandantentrennung per RLS (R-4.2).
// Die Anwendung verbindet sich als tagesbericht_app (DATABASE_URL), Testdaten
// für organisation legt die Migrationsrolle an (DATABASE_MIGRATION_URL).
import { randomUUID } from 'node:crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { parseEnv, postgresUrl } from './config.js';
import { createDb, withOrg, type Tx } from './db.js';
import { APP_ROLE, LOGIN_LOOKUP_ROLE, MIGRATION_ROLE } from './roles.js';
import { benutzer, einladung, organisation } from './schema.js';

const env = parseEnv(
  z.object({
    DATABASE_URL: postgresUrl('DATABASE_URL'),
    DATABASE_MIGRATION_URL: postgresUrl('DATABASE_MIGRATION_URL'),
  }),
);

const app = createDb(env.DATABASE_URL);
const owner = createDb(env.DATABASE_MIGRATION_URL);

interface Mandant {
  orgId: string;
  benutzerId: string;
  einladungId: string;
}

let a: Mandant;
let b: Mandant;

async function anlegen(name: string): Promise<Mandant> {
  const [org] = await owner.db
    .insert(organisation)
    .values({ name: `Test ${name} ${randomUUID()}` })
    .returning();
  const orgId = org!.id;
  // Fachliche Zeilen legt die Anwendungsrolle im eigenen Kontext an.
  return withOrg(app.db, orgId, async (tx) => {
    const [user] = await tx
      .insert(benutzer)
      .values({
        orgId,
        email: `bauleitung@${name}.example`,
        name: `Bauleitung ${name}`,
        rolle: 'bauleitung',
      })
      .returning();
    // Einladen darf nur die Bauleitung (Migration 0006).
    await tx.execute(
      sql`select set_config('app.current_benutzer', ${user!.id}, true)`,
    );
    const [inv] = await tx
      .insert(einladung)
      .values({
        orgId,
        email: `neu@${name}.example`,
        rolle: 'mitarbeiter',
        tokenHash: randomUUID(),
        gueltigBis: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      })
      .returning();
    return { orgId, benutzerId: user!.id, einladungId: inv!.id };
  });
}

// Drizzle verpackt Datenbankfehler; die Meldung von PostgreSQL steht in cause.
async function fehlerVon(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const cause = (e as { cause?: unknown }).cause;
    return cause instanceof Error ? cause.message : String(e);
  }
  throw new Error('Erwarteter Datenbankfehler blieb aus');
}

beforeAll(async () => {
  a = await anlegen('a');
  b = await anlegen('b');
});

afterAll(async () => {
  // Aufräumen nur im Test: Die Migrationsrolle unterliegt wegen FORCE ebenfalls
  // der Policy und braucht deshalb je Organisation den Kontext.
  for (const m of [a, b].filter(Boolean)) {
    await withOrg(owner.db, m.orgId, async (tx) => {
      await tx.delete(einladung).where(eq(einladung.orgId, m.orgId));
      await tx.delete(benutzer).where(eq(benutzer.orgId, m.orgId));
    });
  }
  await owner.db.delete(organisation).where(
    inArray(
      organisation.id,
      [a, b].filter(Boolean).map((m) => m.orgId),
    ),
  );
  await Promise.all([app.close(), owner.close()]);
});

describe('ohne Mandantenkontext', () => {
  it('sind benutzer und einladung leer', async () => {
    expect(await app.db.select().from(benutzer)).toEqual([]);
    expect(await app.db.select().from(einladung)).toEqual([]);
  });

  it('sind sie auch auf einer Verbindung leer, die vorher Kontext hatte', async () => {
    const single = createDb(env.DATABASE_URL, { max: 1 });
    try {
      await withOrg(single.db, a.orgId, async (tx) => {
        expect(await tx.select().from(benutzer)).toHaveLength(1);
      });
      // Nach der Transaktion ist die Einstellung '' statt NULL.
      const [row] = await single.db.execute<{ org: string | null }>(
        sql`select current_setting('app.current_org', true) as org`,
      );
      expect(row?.org).toBe('');
      expect(await single.db.select().from(benutzer)).toEqual([]);
      expect(await single.db.select().from(einladung)).toEqual([]);
    } finally {
      await single.close();
    }
  });

  it('lehnt ungültige orgId in withOrg ab', async () => {
    await expect(withOrg(app.db, 'keine-uuid', async () => 1)).rejects.toThrow(
      /orgId/,
    );
  });
});

describe('Primärschlüssel', () => {
  it('sind UUIDv7', () => {
    const v7 =
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    for (const m of [a, b]) {
      expect(m.orgId).toMatch(v7);
      expect(m.benutzerId).toMatch(v7);
      expect(m.einladungId).toMatch(v7);
    }
  });
});

describe('mit Kontext Organisation A', () => {
  it('sieht nur die eigenen Zeilen (Positivkontrolle)', async () => {
    await withOrg(app.db, a.orgId, async (tx) => {
      const users = await tx.select().from(benutzer);
      const invs = await tx.select().from(einladung);
      expect(users.map((u) => u.id)).toEqual([a.benutzerId]);
      expect(invs.map((i) => i.id)).toEqual([a.einladungId]);
    });
  });

  it('kann Zeilen von B nicht lesen', async () => {
    await withOrg(app.db, a.orgId, async (tx) => {
      expect(
        await tx.select().from(benutzer).where(eq(benutzer.id, b.benutzerId)),
      ).toEqual([]);
      expect(
        await tx
          .select()
          .from(einladung)
          .where(eq(einladung.id, b.einladungId)),
      ).toEqual([]);
    });
  });

  it('kann Zeilen von B nicht ändern', async () => {
    await withOrg(app.db, a.orgId, async (tx) => {
      expect(
        await tx
          .update(benutzer)
          .set({ name: 'übernommen', aktiv: false })
          .where(eq(benutzer.id, b.benutzerId))
          .returning(),
      ).toEqual([]);
      expect(
        await tx
          .update(einladung)
          .set({ eingeloestAm: new Date() })
          .where(eq(einladung.id, b.einladungId))
          .returning(),
      ).toEqual([]);
    });
    await withOrg(app.db, b.orgId, async (tx) => {
      const [user] = await tx
        .select()
        .from(benutzer)
        .where(eq(benutzer.id, b.benutzerId));
      const [inv] = await tx
        .select()
        .from(einladung)
        .where(eq(einladung.id, b.einladungId));
      expect(user).toMatchObject({ name: 'Bauleitung b', aktiv: true });
      expect(inv?.eingeloestAm).toBeNull();
    });
  });

  it('kann Zeilen von B nicht löschen', async () => {
    for (const [table, id] of [
      [benutzer, b.benutzerId],
      [einladung, b.einladungId],
    ] as const) {
      const meldung = await fehlerVon(
        withOrg(app.db, a.orgId, (tx) =>
          tx.delete(table).where(eq(table.id, id)),
        ),
      );
      expect(meldung).toMatch(/permission denied/);
    }
    await withOrg(app.db, b.orgId, async (tx) => {
      expect(await tx.select().from(benutzer)).toHaveLength(1);
      expect(await tx.select().from(einladung)).toHaveLength(1);
    });
  });

  it('kann keine Zeilen mit org_id von B anlegen oder dorthin verschieben', async () => {
    const anlegen = await fehlerVon(
      withOrg(app.db, a.orgId, (tx) =>
        tx.insert(benutzer).values({
          orgId: b.orgId,
          email: 'fremd@a.example',
          name: 'Fremd',
          rolle: 'mitarbeiter',
        }),
      ),
    );
    expect(anlegen).toMatch(/row-level security/);

    const verschieben = await fehlerVon(
      withOrg(app.db, a.orgId, (tx) =>
        tx
          .update(benutzer)
          .set({ orgId: b.orgId })
          .where(eq(benutzer.id, a.benutzerId)),
      ),
    );
    expect(verschieben).toMatch(/row-level security/);

    // An einladung darf die Anwendung org_id gar nicht ändern (Migration 0006).
    const einladungVerschieben = await fehlerVon(
      withOrg(app.db, a.orgId, (tx) =>
        tx
          .update(einladung)
          .set({ orgId: b.orgId })
          .where(eq(einladung.id, a.einladungId)),
      ),
    );
    expect(einladungVerschieben).toMatch(/permission denied/);
  });
});

describe('Anwendungsrolle', () => {
  it('ist weder Superuser noch hat sie BYPASSRLS', async () => {
    const [row] = await app.db.execute<{
      rolname: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
    }>(
      sql`select rolname, rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
    );
    expect(row).toEqual({
      rolname: APP_ROLE,
      rolsuper: false,
      rolbypassrls: false,
    });
  });

  it('ist nicht Eigentümerin; RLS ist aktiv und erzwungen', async () => {
    const rows = await app.db.execute<{
      relname: string;
      owner: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(sql`
      select relname, pg_get_userbyid(relowner) as owner,
             relrowsecurity, relforcerowsecurity
      from pg_class
      where relname in ('benutzer', 'einladung') and relkind = 'r'
      order by relname`);
    expect([...rows]).toEqual([
      {
        relname: 'benutzer',
        owner: MIGRATION_ROLE,
        relrowsecurity: true,
        relforcerowsecurity: true,
      },
      {
        relname: 'einladung',
        owner: MIGRATION_ROLE,
        relrowsecurity: true,
        relforcerowsecurity: true,
      },
    ]);
  });

  it('kann RLS nicht per row_security = off abschalten', async () => {
    const meldung = await fehlerVon(
      withOrg(app.db, a.orgId, async (tx) => {
        await tx.execute(sql`set local row_security = off`);
        return tx.select().from(benutzer);
      }),
    );
    expect(meldung).toMatch(/row-level security/);
  });
});

describe('organisation', () => {
  it('ist ohne Kontext leer', async () => {
    expect(await app.db.select().from(organisation)).toEqual([]);
  });

  it('zeigt mit Kontext A nur Organisation A, nicht B', async () => {
    await withOrg(app.db, a.orgId, async (tx) => {
      const orgs = await tx.select().from(organisation);
      expect(orgs.map((o) => o.id)).toEqual([a.orgId]);
      expect(
        await tx
          .select()
          .from(organisation)
          .where(eq(organisation.id, b.orgId)),
      ).toEqual([]);
    });
  });

  it('ist für die Anwendung schreibgeschützt', async () => {
    const versuche = [
      (tx: Tx) => tx.insert(organisation).values({ name: 'Fremd' }),
      (tx: Tx) =>
        tx
          .update(organisation)
          .set({ name: 'übernommen' })
          .where(eq(organisation.id, a.orgId)),
      (tx: Tx) => tx.delete(organisation).where(eq(organisation.id, a.orgId)),
    ];
    for (const versuch of versuche) {
      const meldung = await fehlerVon(withOrg(app.db, a.orgId, versuch));
      expect(meldung).toMatch(/permission denied/);
    }
  });

  it('hat RLS aktiv, ohne FORCE (Eigentümerin legt Organisationen an)', async () => {
    const [row] = await app.db.execute<{
      owner: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(sql`
      select pg_get_userbyid(relowner) as owner, relrowsecurity, relforcerowsecurity
      from pg_class where relname = 'organisation' and relkind = 'r'`);
    expect(row).toEqual({
      owner: MIGRATION_ROLE,
      relrowsecurity: true,
      relforcerowsecurity: false,
    });
  });
});

describe('Anmeldefunktion anmeldung_benutzer', () => {
  type Treffer = {
    id: string;
    org_id: string;
    passwort_hash: string | null;
    aktiv: boolean;
  };

  it('findet genau den Benutzer zur E-Mail, ohne Groß- und Kleinschreibung', async () => {
    const rows = await app.db.execute<Treffer>(
      sql`select * from anmeldung_benutzer(${'BAULEITUNG@B.example'})`,
    );
    expect([...rows]).toEqual([
      { id: b.benutzerId, org_id: b.orgId, passwort_hash: null, aktiv: true },
    ]);
  });

  it('liefert nichts für unbekannte E-Mail und keine Mustersuche', async () => {
    for (const email of ['niemand@a.example', '%', 'bauleitung@%']) {
      const rows = await app.db.execute<Treffer>(
        sql`select * from anmeldung_benutzer(${email})`,
      );
      expect([...rows]).toEqual([]);
    }
  });

  it('lockert RLS für die Anwendung nicht', async () => {
    expect(await app.db.select().from(benutzer)).toEqual([]);
  });

  it('gehört einer Rolle ohne Login und ohne BYPASSRLS; nur die Anwendung darf sie ausführen', async () => {
    const [row] = await app.db.execute<{
      owner: string;
      prosecdef: boolean;
      rolcanlogin: boolean;
      rolbypassrls: boolean;
      public_darf: boolean;
      app_darf: boolean;
      owner_create: boolean;
    }>(sql`
      select pg_get_userbyid(p.proowner) as owner, p.prosecdef,
             r.rolcanlogin, r.rolbypassrls,
             exists (select 1 from aclexplode(p.proacl) acl
                     where acl.grantee = 0 and acl.privilege_type = 'EXECUTE') as public_darf,
             has_function_privilege(${APP_ROLE}, p.oid, 'EXECUTE') as app_darf,
             has_schema_privilege(r.rolname, 'public', 'CREATE') as owner_create
      from pg_proc p join pg_roles r on r.oid = p.proowner
      where p.proname = 'anmeldung_benutzer'`);
    expect(row).toEqual({
      owner: LOGIN_LOOKUP_ROLE,
      prosecdef: true,
      rolcanlogin: false,
      rolbypassrls: false,
      public_darf: false,
      app_darf: true,
      owner_create: false,
    });
  });
});

describe('Einladen nur durch die Bauleitung (R-3.1)', () => {
  function einfuegen(orgId: string, benutzerId?: string) {
    return withOrg(
      app.db,
      orgId,
      (tx) =>
        tx.insert(einladung).values({
          orgId,
          email: 'policy@a.example',
          rolle: 'mitarbeiter',
          tokenHash: randomUUID(),
          gueltigBis: new Date(),
        }),
      benutzerId,
    );
  }

  it('erlaubt der Bauleitung das Anlegen (Positivkontrolle)', async () => {
    await expect(einfuegen(a.orgId, a.benutzerId)).resolves.toBeDefined();
  });

  it('verweigert es ohne Benutzerkontext und mit Benutzer einer anderen Organisation', async () => {
    for (const benutzerId of [undefined, b.benutzerId]) {
      expect(await fehlerVon(einfuegen(a.orgId, benutzerId))).toMatch(
        /row-level security/,
      );
    }
  });

  it.each([
    ['Mitarbeiter', { rolle: 'mitarbeiter', aktiv: true }],
    ['deaktivierte Bauleitung', { rolle: 'bauleitung', aktiv: false }],
  ] as const)('verweigert es: %s', async (_, werte) => {
    const [user] = await withOrg(app.db, a.orgId, (tx) =>
      tx
        .insert(benutzer)
        .values({
          orgId: a.orgId,
          email: `${randomUUID()}@a.example`,
          name: 'Ohne Recht',
          ...werte,
        })
        .returning(),
    );
    expect(await fehlerVon(einfuegen(a.orgId, user!.id))).toMatch(
      /row-level security/,
    );
  });

  it('erlaubt an bestehenden Einladungen nur eingeloest_am zu ändern', async () => {
    for (const werte of [
      { rolle: 'bauleitung' as const },
      { gueltigBis: new Date() },
      { email: 'anders@a.example' },
      { tokenHash: 'x' },
    ]) {
      const meldung = await fehlerVon(
        withOrg(app.db, a.orgId, (tx) =>
          tx
            .update(einladung)
            .set(werte)
            .where(eq(einladung.id, a.einladungId)),
        ),
      );
      expect(meldung).toMatch(/permission denied/);
    }
  });
});

describe('Funktion einladung_organisation', () => {
  it('liefert nur die org_id zu einem exakten Token-Hash', async () => {
    const [inv] = await withOrg(app.db, b.orgId, (tx) =>
      tx.select().from(einladung).where(eq(einladung.id, b.einladungId)),
    );
    for (const [hash, erwartet] of [
      [inv!.tokenHash, b.orgId],
      ['%', null],
      ['', null],
    ] as const) {
      const [row] = await app.db.execute<{ org: string | null }>(
        sql`select einladung_organisation(${hash}) as org`,
      );
      expect(row!.org).toBe(erwartet);
    }
  });

  it('gehört der Rolle ohne Login; nur die Anwendung darf sie ausführen', async () => {
    const [row] = await app.db.execute(sql`
      select pg_get_userbyid(p.proowner) as owner, p.prosecdef,
             exists (select 1 from aclexplode(p.proacl) acl
                     where acl.grantee = 0 and acl.privilege_type = 'EXECUTE') as public_darf,
             has_function_privilege(${APP_ROLE}, p.oid, 'EXECUTE') as app_darf,
             has_schema_privilege(p.proowner, 'public', 'CREATE') as owner_create
      from pg_proc p where p.proname = 'einladung_organisation'`);
    expect(row).toEqual({
      owner: LOGIN_LOOKUP_ROLE,
      prosecdef: true,
      public_darf: false,
      app_darf: true,
      owner_create: false,
    });
  });
});

describe('E-Mail', () => {
  it('ist global eindeutig, auch über Organisationen hinweg', async () => {
    const meldung = await fehlerVon(
      withOrg(app.db, b.orgId, (tx) =>
        tx.insert(benutzer).values({
          orgId: b.orgId,
          email: 'Bauleitung@A.example',
          name: 'Doppelt',
          rolle: 'mitarbeiter',
        }),
      ),
    );
    expect(meldung).toMatch(/benutzer_email_unique/);
  });
});
