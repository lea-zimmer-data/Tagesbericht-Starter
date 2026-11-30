// Testhilfe: räumt die Zeilen aus AP-C einer Testorganisation auf.
import { eq } from 'drizzle-orm';
import { withOrg, type Db } from './db.js';
import {
  auditEintrag,
  auftraggeber,
  berichtBehinderung,
  berichtGeraet,
  berichtMaterial,
  berichtStunde,
  geraet,
  mitarbeiter,
  projekt,
  tagesbericht,
} from './schema.js';

/**
 * Alle Tabellen aus AP-C, in Löschreihenfolge: Zeilen vor Berichten, Berichte
 * vor Stammdaten.
 */
export const berichtTabellen = {
  audit_eintrag: auditEintrag,
  bericht_stunde: berichtStunde,
  bericht_geraet: berichtGeraet,
  bericht_material: berichtMaterial,
  bericht_behinderung: berichtBehinderung,
  tagesbericht,
  projekt,
  auftraggeber,
  mitarbeiter,
  geraet,
};

/**
 * Nur im Test: Die Anwendung darf nicht löschen (R-5.5). Die Migrationsrolle
 * unterliegt wegen FORCE denselben Policies und sieht Berichte nur als Bauleitung.
 */
export async function berichteLoeschen(
  owner: Db,
  orgId: string,
  bauleitungId: string,
) {
  await withOrg(
    owner,
    orgId,
    async (tx) => {
      for (const tabelle of Object.values(berichtTabellen)) {
        await tx.delete(tabelle).where(eq(tabelle.orgId, orgId));
      }
    },
    bauleitungId,
  );
}
