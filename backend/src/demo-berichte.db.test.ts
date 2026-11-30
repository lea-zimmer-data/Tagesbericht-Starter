// Demo-Berichte: Erzeugung und Schreiben gegen die echte PostgreSQL.
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { berichtBody, neueId, zeilenArten } from './bericht-eingabe.js';
import { parseEnv, postgresUrl } from './config.js';
import { createDb, withOrg } from './db.js';
import {
  anlaesse,
  BIS,
  demoBerichte,
  schreibeDemoBerichte,
  VON,
  type DemoBericht,
} from './demo-berichte.js';
import { demo, stammdatenAnlegen, type DemoOrg } from './demo-daten.js';
import { benutzer, organisation, tagesbericht } from './schema.js';
import { berichteLoeschen, berichtTabellen } from './test-bericht.js';

const alle = demo.flatMap((org) =>
  demoBerichte(org).map((b) => ({ ...b, org })),
);
const behinderungen = alle.flatMap((b) => b.eingabe.behinderungen);

describe('Erzeugung', () => {
  it('ergibt 300 Berichte für 2 Organisationen, 6 Baustellen, 3 Monate', () => {
    expect(alle).toHaveLength(300);
    expect(new Set(alle.map((b) => b.org.id)).size).toBe(2);
    expect(new Set(alle.map((b) => b.eingabe.projektId)).size).toBe(6);
    const daten = alle.map((b) => b.eingabe.berichtsdatum);
    expect(new Set(daten.map((d) => d.slice(0, 7)))).toEqual(
      new Set(['2026-09', '2026-10', '2026-11']),
    );
    expect(daten.every((d) => d >= VON && d <= BIS)).toBe(true);
  });

  it('ist bei jedem Lauf gleich', () => {
    for (const org of demo) {
      expect(demoBerichte(org)).toEqual(demoBerichte(org));
    }
  });

  it('besteht die Eingabeprüfung der API', () => {
    for (const { eingabe } of alle) {
      expect(berichtBody.parse(eingabe)).toEqual(eingabe);
    }
  });

  it('vergibt eindeutige UUIDv7', () => {
    const ids = alle.flatMap((b) => [
      b.id,
      ...zeilenArten.flatMap((art) => b.eingabe[art].map((z) => z.id)),
    ]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(neueId.parse(id)).toBe(id);
  });

  it('passt zu Laufzeit der Baustelle und Personal', () => {
    for (const { org, eingabe } of alle) {
      const p = org.projekte.find((x) => x.id === eingabe.projektId)!;
      expect(eingabe.berichtsdatum >= p.startDatum).toBe(true);
      expect(eingabe.berichtsdatum <= p.endDatum).toBe(true);
      const personen = eingabe.stunden.map((s) => s.mitarbeiterId);
      expect(new Set(personen).size).toBe(personen.length);
      expect(personen.length).toBeGreaterThan(0);
    }
  });

  it('setzt niemanden am selben Tag auf zwei Baustellen, ein Wetter je Ort', () => {
    const belegt = new Set<string>();
    const wetter = new Map<string, string>();
    for (const { org, eingabe: e } of alle) {
      for (const id of [
        ...e.stunden.map((s) => s.mitarbeiterId),
        ...e.geraete.map((g) => g.geraetId),
      ]) {
        const schluessel = `${e.berichtsdatum} ${id}`;
        expect(belegt.has(schluessel)).toBe(false);
        belegt.add(schluessel);
      }
      const tag = `${e.berichtsdatum} ${org.id}`;
      const lage = `${e.wetterText} ${e.temperaturC}`;
      expect(wetter.get(tag) ?? lage).toBe(lage);
      wetter.set(tag, lage);
    }
  });

  it('enthält abwechslungsreiche Behinderungen aus allen fünf Anlässen', () => {
    const mit = alle.filter((b) => b.anlaesse.length);
    expect(mit.length).toBeGreaterThan(50);
    expect(mit.length).toBeLessThan(110);
    for (const anlass of anlaesse) {
      expect(
        mit.filter((b) => b.anlaesse.includes(anlass)).length,
        anlass,
      ).toBeGreaterThanOrEqual(5);
    }
    const texte = new Set(behinderungen.map((b) => b.beschreibung));
    expect(texte.size / behinderungen.length).toBeGreaterThanOrEqual(0.8);
    for (const b of alle.filter((x) => x.anlaesse.includes('starkregen'))) {
      expect(b.eingabe.wetterText).toBe('Starkregen');
    }
  });

  it('lässt etwa jeden zehnten Bericht als Entwurf, nie auf archivierten Baustellen', () => {
    const entwuerfe = alle.filter((b) => !b.freigegeben);
    expect(entwuerfe.length).toBeGreaterThan(15);
    expect(entwuerfe.length).toBeLessThan(50);
    for (const { org, eingabe } of entwuerfe) {
      const p = org.projekte.find((x) => x.id === eingabe.projektId)!;
      expect(p.archiviertAm).toBeUndefined();
    }
  });
});

describe('Schreiben', () => {
  const env = parseEnv(
    z.object({
      DATABASE_URL: postgresUrl('DATABASE_URL'),
      DATABASE_MIGRATION_URL: postgresUrl('DATABASE_MIGRATION_URL'),
    }),
  );
  const appDb = createDb(env.DATABASE_URL);
  const owner = createDb(env.DATABASE_MIGRATION_URL);
  let org: DemoOrg;
  let berichte: DemoBericht[];
  const benutzerIds: string[] = [];

  beforeAll(async () => {
    // Kopie der ersten Demo-Organisation mit eigenen IDs, neben echten Demo-Daten.
    let text = JSON.stringify(demo[0]);
    for (const id of new Set(text.match(/019a0000-[0-9a-f-]{27}/g))) {
      const [row] = await appDb.db.execute<{ id: string }>(
        sql`select uuidv7() as id`,
      );
      text = text.replaceAll(id, row!.id);
    }
    org = JSON.parse(text) as DemoOrg;
    await owner.db
      .insert(organisation)
      .values({ id: org.id, name: `Demo-Test ${randomUUID()}` });
    for (const b of org.benutzer) {
      const [row] = await withOrg(appDb.db, org.id, (tx) =>
        tx
          .insert(benutzer)
          .values({
            orgId: org.id,
            email: `${randomUUID()}@demo-test.example`,
            name: b.name,
            rolle: b.rolle,
          })
          .returning(),
      );
      benutzerIds.push(row!.id);
    }
    await withOrg(
      appDb.db,
      org.id,
      (tx) => stammdatenAnlegen(tx, org),
      benutzerIds[0],
    );
    // Anderer Startwert, damit die IDs nicht mit echten Demo-Daten kollidieren.
    berichte = demoBerichte(org, 4711);
  });

  afterAll(async () => {
    if (org) {
      await berichteLoeschen(owner.db, org.id, benutzerIds[0]!);
      await withOrg(owner.db, org.id, (tx) =>
        tx.delete(benutzer).where(eq(benutzer.orgId, org.id)),
      );
      await owner.db.delete(organisation).where(eq(organisation.id, org.id));
    }
    await Promise.all([appDb.close(), owner.close()]);
  });

  function bestand() {
    return withOrg(
      appDb.db,
      org.id,
      async (tx) => {
        const inhalt: Record<string, unknown[]> = {};
        for (const [name, tabelle] of Object.entries(berichtTabellen)) {
          inhalt[name] = await tx.select().from(tabelle).orderBy(tabelle.id);
        }
        return inhalt;
      },
      benutzerIds[0],
    );
  }

  it('legt alles an, ein zweiter Lauf ändert nichts, geänderte Entwürfe bleiben', async () => {
    expect(
      await schreibeDemoBerichte(appDb.db, org.id, benutzerIds, berichte),
    ).toBe(berichte.length);
    const entwurf = berichte.find((b) => !b.freigegeben)!;
    const wer = benutzerIds[entwurf.erfasser]!;
    await withOrg(
      appDb.db,
      org.id,
      (tx) =>
        tx
          .update(tagesbericht)
          .set({ bemerkung: 'von Hand geändert' })
          .where(eq(tagesbericht.id, entwurf.id)),
      wer,
    );

    const vorher = await bestand();
    expect(vorher.tagesbericht).toHaveLength(150);
    expect(vorher.bericht_behinderung).toHaveLength(
      berichte.flatMap((b) => b.eingabe.behinderungen).length,
    );
    // Je Bericht ein Eintrag fürs Anlegen, je Freigabe einer mehr.
    expect(vorher.audit_eintrag).toHaveLength(
      berichte.length + berichte.filter((b) => b.freigegeben).length,
    );

    expect(
      await schreibeDemoBerichte(appDb.db, org.id, benutzerIds, berichte),
    ).toBe(0);
    expect(await bestand()).toEqual(vorher);
  }, 60_000);
});
