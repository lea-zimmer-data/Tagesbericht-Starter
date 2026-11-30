// Demo-Daten (F-01): zwei erfundene Organisationen mit je einer Bauleitung und
// drei Mitarbeitern, dazu Stammdaten (Auftraggeber, Baustellen, Mitarbeiter,
// Geräte). Wiederholbar: feste IDs und E-Mails, Upsert statt Insert.
//
// Rollen:
// - organisation legt tagesbericht_migration an (DATABASE_MIGRATION_URL). Sie
//   ist Eigentümerin; tagesbericht_app hat dort nur SELECT.
// - benutzer legt tagesbericht_app im Kontext der Organisation an
//   (DATABASE_URL, withOrg), also auf demselben Weg wie die Anwendung.
// - Stammdaten ebenso, im Kontext der Bauleitung: Nur sie darf sie schreiben
//   (Migration 0008).
//
// Passwörter stehen nicht im Repo: DEMO_PASSWORT (für alle) oder je Benutzer
// ein Zufallswert. Jeder Lauf setzt sie neu und gibt sie einmal aus.
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { parseEnv, postgresUrl } from './config.js';
import { createDb, withOrg } from './db.js';
import { demo, stammdatenAnlegen, type Rolle } from './demo-daten.js';
import { hashPassword } from './password.js';

const env = parseEnv(
  z.object({
    DATABASE_URL: postgresUrl('DATABASE_URL'),
    DATABASE_MIGRATION_URL: postgresUrl('DATABASE_MIGRATION_URL'),
    DEMO_PASSWORT: z
      .string()
      .optional()
      .transform((v) => v || undefined)
      .pipe(
        z
          .string()
          .min(12, { message: 'DEMO_PASSWORT braucht mindestens 12 Zeichen' })
          .optional(),
      ),
  }),
);

const owner = createDb(env.DATABASE_MIGRATION_URL, { max: 1 });
const app = createDb(env.DATABASE_URL, { max: 1 });
const ausgabe: {
  organisation: string;
  email: string;
  rolle: Rolle;
  passwort: string;
}[] = [];

try {
  for (const org of demo) {
    await owner.db.execute(sql`
      insert into organisation (id, name, anschrift)
      values (${org.id}, ${org.name}, ${org.anschrift})
      on conflict (id) do update
        set name = excluded.name, anschrift = excluded.anschrift`);

    let bauleitungId: string | undefined;
    await withOrg(app.db, org.id, async (tx) => {
      for (const b of org.benutzer) {
        const passwort =
          env.DEMO_PASSWORT ?? randomBytes(12).toString('base64url');
        const hash = await hashPassword(passwort);
        const [row] = await tx.execute<{ id: string }>(sql`
          insert into benutzer (org_id, email, name, rolle, passwort_hash, aktiv)
          values (${org.id}, ${b.email}, ${b.name}, ${b.rolle}, ${hash}, true)
          on conflict (lower(email)) do update
            set name = excluded.name, rolle = excluded.rolle,
                passwort_hash = excluded.passwort_hash, aktiv = true
          returning id`);
        if (b.rolle === 'bauleitung') bauleitungId = row!.id;
        ausgabe.push({
          organisation: org.name,
          email: b.email,
          rolle: b.rolle,
          passwort: env.DEMO_PASSWORT ? '(DEMO_PASSWORT)' : passwort,
        });
      }
    });

    await withOrg(
      app.db,
      org.id,
      (tx) => stammdatenAnlegen(tx, org),
      bauleitungId,
    );
  }

  console.log(
    `Demo-Daten angelegt: ${demo.length} Organisationen, ${ausgabe.length} Benutzer.`,
  );
  console.log(
    'Passwörter gelten bis zum nächsten Lauf und werden nirgends gespeichert:',
  );
  console.table(ausgabe);
} finally {
  await Promise.all([owner.close(), app.close()]);
}
