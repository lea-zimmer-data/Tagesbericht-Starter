// npm run seed:berichte: rund 300 erfundene Demo-Berichte. Wiederholbar, setzt
// keine Passwörter zurück. Läuft nur als tagesbericht_app (DATABASE_URL), also
// unter denselben Datenbankregeln wie die Anwendung.
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { parseEnv, postgresUrl } from './config.js';
import { createDb, withOrg } from './db.js';
import { demoBerichte, schreibeDemoBerichte } from './demo-berichte.js';
import { demo, stammdatenAnlegen } from './demo-daten.js';
import { benutzer } from './schema.js';

const env = parseEnv(z.object({ DATABASE_URL: postgresUrl('DATABASE_URL') }));
const app = createDb(env.DATABASE_URL, { max: 1 });

try {
  for (const org of demo) {
    const rows = await withOrg(app.db, org.id, (tx) =>
      tx
        .select({ id: benutzer.id, email: benutzer.email })
        .from(benutzer)
        .where(
          and(
            eq(benutzer.aktiv, true),
            inArray(
              benutzer.email,
              org.benutzer.map((b) => b.email),
            ),
          ),
        ),
    );
    const ids = org.benutzer.map(
      (b) => rows.find((r) => r.email === b.email)?.id,
    );
    if (!ids.every((id) => id !== undefined)) {
      throw new Error(
        `${org.name}: Demo-Benutzer fehlen oder sind deaktiviert. Zuerst npm run seed ausführen.`,
      );
    }
    const bauleitung =
      ids[org.benutzer.findIndex((b) => b.rolle === 'bauleitung')];
    await withOrg(
      app.db,
      org.id,
      (tx) => stammdatenAnlegen(tx, org),
      bauleitung,
    );
    const berichte = demoBerichte(org);
    const neu = await schreibeDemoBerichte(app.db, org.id, ids, berichte);
    console.log(
      `${org.name}: ${neu} Berichte angelegt, ${berichte.length - neu} schon vorhanden.`,
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await app.close();
}
