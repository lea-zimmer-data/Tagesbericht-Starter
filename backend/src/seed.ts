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
import { createDb, withOrg, type Tx } from './db.js';
import { hashPassword } from './password.js';

type Rolle = 'bauleitung' | 'mitarbeiter';

interface DemoOrg {
  id: string;
  name: string;
  anschrift: string;
  benutzer: { name: string; email: string; rolle: Rolle }[];
  auftraggeber: {
    id: string;
    name: string;
    anschrift: string;
    kontaktName: string;
    kontaktEmail: string;
  }[];
  projekte: {
    id: string;
    nummer: string;
    name: string;
    auftraggeberId: string;
    adresse: string;
    startDatum: string;
    endDatum: string;
    archiviertAm?: string;
  }[];
  mitarbeiter: {
    id: string;
    personalnummer: string;
    name: string;
    aktiv: boolean;
  }[];
  geraete: { id: string; kennung: string; bezeichnung: string }[];
}

// Feste UUIDv7: Organisation, Art der Zeile, laufende Nummer.
type Art = 1 | 2 | 3 | 4;
const AUFTRAGGEBER: Art = 1;
const PROJEKT: Art = 2;
const MITARBEITER: Art = 3;
const GERAET: Art = 4;
const demoId = (org: number, art: Art, nr: number) =>
  `019a0000-0000-7000-8000-0000000${org}${art}${String(nr).padStart(3, '0')}`;

// Alles erfunden. Feste UUIDv7, damit ein zweiter Lauf dieselben Zeilen trifft.
const demo: DemoOrg[] = [
  {
    id: '019a0000-0000-7000-8000-000000000001',
    name: 'Hochbau Morgenrot GmbH',
    anschrift: 'Sonnenstraße 12, 10115 Beispielstadt',
    benutzer: [
      {
        name: 'Henrike Sommerfeld',
        email: 'henrike.sommerfeld@morgenrot.example',
        rolle: 'bauleitung',
      },
      {
        name: 'Jonas Kerber',
        email: 'jonas.kerber@morgenrot.example',
        rolle: 'mitarbeiter',
      },
      {
        name: 'Mira Albrecht',
        email: 'mira.albrecht@morgenrot.example',
        rolle: 'mitarbeiter',
      },
      {
        name: 'Emil Vogtmann',
        email: 'emil.vogtmann@morgenrot.example',
        rolle: 'mitarbeiter',
      },
    ],
    auftraggeber: [
      {
        id: demoId(1, AUFTRAGGEBER, 1),
        name: 'Wohnbau Seeblick eG',
        anschrift: 'Uferweg 8, 10115 Beispielstadt',
        kontaktName: 'Greta Mannstein',
        kontaktEmail: 'greta.mannstein@seeblick.example',
      },
      {
        id: demoId(1, AUFTRAGGEBER, 2),
        name: 'Stadt Beispielstadt, Hochbauamt',
        anschrift: 'Rathausplatz 1, 10115 Beispielstadt',
        kontaktName: 'Oskar Lindner',
        kontaktEmail: 'oskar.lindner@beispielstadt.example',
      },
    ],
    projekte: [
      {
        id: demoId(1, PROJEKT, 1),
        nummer: 'M-2601',
        name: 'Wohnanlage Seeblick, Haus A',
        auftraggeberId: demoId(1, AUFTRAGGEBER, 1),
        adresse: 'Uferweg 10, 10115 Beispielstadt',
        startDatum: '2026-03-02',
        endDatum: '2027-02-26',
      },
      {
        id: demoId(1, PROJEKT, 2),
        nummer: 'M-2602',
        name: 'Erweiterung Grundschule Ahornallee',
        auftraggeberId: demoId(1, AUFTRAGGEBER, 2),
        adresse: 'Ahornallee 4, 10115 Beispielstadt',
        startDatum: '2026-06-15',
        endDatum: '2027-06-30',
      },
      {
        id: demoId(1, PROJEKT, 3),
        nummer: 'M-2503',
        name: 'Sanierung Bürgerhaus',
        auftraggeberId: demoId(1, AUFTRAGGEBER, 2),
        adresse: 'Marktgasse 2, 10115 Beispielstadt',
        startDatum: '2025-04-01',
        endDatum: '2026-03-31',
        archiviertAm: '2026-04-15T10:00:00Z',
      },
    ],
    mitarbeiter: [
      {
        id: demoId(1, MITARBEITER, 1),
        personalnummer: '1001',
        name: 'Jonas Kerber',
        aktiv: true,
      },
      {
        id: demoId(1, MITARBEITER, 2),
        personalnummer: '1002',
        name: 'Mira Albrecht',
        aktiv: true,
      },
      {
        id: demoId(1, MITARBEITER, 3),
        personalnummer: '1003',
        name: 'Emil Vogtmann',
        aktiv: true,
      },
      {
        id: demoId(1, MITARBEITER, 4),
        personalnummer: '1004',
        name: 'Rosa Tannhoff',
        aktiv: false,
      },
    ],
    geraete: [
      {
        id: demoId(1, GERAET, 1),
        kennung: 'BAG-01',
        bezeichnung: 'Mobilbagger 15 t',
      },
      {
        id: demoId(1, GERAET, 2),
        kennung: 'KRA-01',
        bezeichnung: 'Turmdrehkran',
      },
      {
        id: demoId(1, GERAET, 3),
        kennung: 'RUE-01',
        bezeichnung: 'Rüttelplatte',
      },
    ],
  },
  {
    id: '019a0000-0000-7000-8000-000000000002',
    name: 'Tiefbau Lindenfeld KG',
    anschrift: 'Am Lindenhang 3, 20095 Musterhafen',
    benutzer: [
      {
        name: 'Konrad Wiesner',
        email: 'konrad.wiesner@lindenfeld.example',
        rolle: 'bauleitung',
      },
      {
        name: 'Lena Hofstetter',
        email: 'lena.hofstetter@lindenfeld.example',
        rolle: 'mitarbeiter',
      },
      {
        name: 'Paul Brückner',
        email: 'paul.brueckner@lindenfeld.example',
        rolle: 'mitarbeiter',
      },
      {
        name: 'Selin Arda',
        email: 'selin.arda@lindenfeld.example',
        rolle: 'mitarbeiter',
      },
    ],
    auftraggeber: [
      {
        id: demoId(2, AUFTRAGGEBER, 1),
        name: 'Hafenwerke Musterhafen GmbH',
        anschrift: 'Kaistraße 20, 20095 Musterhafen',
        kontaktName: 'Nils Ahrendt',
        kontaktEmail: 'nils.ahrendt@hafenwerke.example',
      },
      {
        id: demoId(2, AUFTRAGGEBER, 2),
        name: 'Stadtentwässerung Musterhafen',
        anschrift: 'Am Wehr 5, 20095 Musterhafen',
        kontaktName: 'Britta Sander',
        kontaktEmail: 'britta.sander@entwaesserung.example',
      },
    ],
    projekte: [
      {
        id: demoId(2, PROJEKT, 1),
        nummer: 'L-2601',
        name: 'Kanalerneuerung Deichstraße',
        auftraggeberId: demoId(2, AUFTRAGGEBER, 2),
        adresse: 'Deichstraße, 20095 Musterhafen',
        startDatum: '2026-02-16',
        endDatum: '2026-12-18',
      },
      {
        id: demoId(2, PROJEKT, 2),
        nummer: 'L-2602',
        name: 'Zufahrt Containerlager',
        auftraggeberId: demoId(2, AUFTRAGGEBER, 1),
        adresse: 'Kaistraße 30, 20095 Musterhafen',
        startDatum: '2026-05-04',
        endDatum: '2027-03-31',
      },
      {
        id: demoId(2, PROJEKT, 3),
        nummer: 'L-2504',
        name: 'Regenrückhaltebecken Lindenhang',
        auftraggeberId: demoId(2, AUFTRAGGEBER, 2),
        adresse: 'Am Lindenhang, 20095 Musterhafen',
        startDatum: '2025-03-10',
        endDatum: '2026-02-27',
        archiviertAm: '2026-03-20T10:00:00Z',
      },
    ],
    mitarbeiter: [
      {
        id: demoId(2, MITARBEITER, 1),
        personalnummer: '2001',
        name: 'Lena Hofstetter',
        aktiv: true,
      },
      {
        id: demoId(2, MITARBEITER, 2),
        personalnummer: '2002',
        name: 'Paul Brückner',
        aktiv: true,
      },
      {
        id: demoId(2, MITARBEITER, 3),
        personalnummer: '2003',
        name: 'Selin Arda',
        aktiv: true,
      },
      {
        id: demoId(2, MITARBEITER, 4),
        personalnummer: '2004',
        name: 'Uwe Petermann',
        aktiv: false,
      },
    ],
    geraete: [
      {
        id: demoId(2, GERAET, 1),
        kennung: 'BAG-07',
        bezeichnung: 'Kettenbagger 22 t',
      },
      {
        id: demoId(2, GERAET, 2),
        kennung: 'WAL-02',
        bezeichnung: 'Vibrationswalze',
      },
      {
        id: demoId(2, GERAET, 3),
        kennung: 'PUM-03',
        bezeichnung: 'Tauchpumpe',
      },
    ],
  },
];

async function stammdatenAnlegen(tx: Tx, org: DemoOrg) {
  for (const a of org.auftraggeber) {
    await tx.execute(sql`
      insert into auftraggeber (id, org_id, name, anschrift, kontakt_name, kontakt_email)
      values (${a.id}, ${org.id}, ${a.name}, ${a.anschrift}, ${a.kontaktName}, ${a.kontaktEmail})
      on conflict (id) do update
        set name = excluded.name, anschrift = excluded.anschrift,
            kontakt_name = excluded.kontakt_name, kontakt_email = excluded.kontakt_email`);
  }
  for (const p of org.projekte) {
    const archiviertAm = p.archiviertAm ?? null;
    await tx.execute(sql`
      insert into projekt (id, org_id, nummer, name, auftraggeber_id, adresse,
                           start_datum, end_datum, status, archiviert_am)
      values (${p.id}, ${org.id}, ${p.nummer}, ${p.name}, ${p.auftraggeberId}, ${p.adresse},
              ${p.startDatum}, ${p.endDatum}, ${archiviertAm ? 'archiviert' : 'aktiv'}, ${archiviertAm})
      on conflict (id) do update
        set nummer = excluded.nummer, name = excluded.name,
            auftraggeber_id = excluded.auftraggeber_id, adresse = excluded.adresse,
            start_datum = excluded.start_datum, end_datum = excluded.end_datum,
            status = excluded.status, archiviert_am = excluded.archiviert_am`);
  }
  for (const m of org.mitarbeiter) {
    await tx.execute(sql`
      insert into mitarbeiter (id, org_id, personalnummer, name, aktiv)
      values (${m.id}, ${org.id}, ${m.personalnummer}, ${m.name}, ${m.aktiv})
      on conflict (id) do update
        set personalnummer = excluded.personalnummer, name = excluded.name,
            aktiv = excluded.aktiv`);
  }
  for (const g of org.geraete) {
    await tx.execute(sql`
      insert into geraet (id, org_id, kennung, bezeichnung, aktiv)
      values (${g.id}, ${org.id}, ${g.kennung}, ${g.bezeichnung}, true)
      on conflict (id) do update
        set kennung = excluded.kennung, bezeichnung = excluded.bezeichnung,
            aktiv = excluded.aktiv`);
  }
}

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
