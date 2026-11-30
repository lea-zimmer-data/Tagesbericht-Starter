import { isNull, sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  pgView,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

// Primärschlüssel als UUIDv7, erzeugt durch die Funktion aus Migration 0001.
const id = () =>
  uuid('id')
    .primaryKey()
    .default(sql`uuidv7()`);

const zeitpunkt = (name: string) => timestamp(name, { withTimezone: true });

const orgId = () =>
  uuid('org_id')
    .notNull()
    .references(() => organisation.id);

interface OrgTabelle {
  id: AnyPgColumn;
  orgId: AnyPgColumn;
}

// Fremdschlüsselprüfungen umgehen RLS. Verweise zwischen fachlichen Tabellen
// laufen deshalb immer über (org_id, id): Ein Verweis auf eine Zeile einer
// anderen Organisation ist unmöglich, auch wenn ihre ID bekannt ist.
const orgSchluessel = (tabelle: string, t: OrgTabelle) =>
  unique(`${tabelle}_org_id_id_unique`).on(t.orgId, t.id);

const orgVerweis = (
  name: string,
  orgSpalte: AnyPgColumn,
  spalte: AnyPgColumn,
  ziel: OrgTabelle,
) =>
  foreignKey({
    name,
    columns: [orgSpalte, spalte],
    foreignColumns: [ziel.orgId, ziel.id],
  });

// Der Client darf die ID vorgeben (Abschnitt 6), aber nur als UUIDv7.
const nurUuidv7 = (tabelle: string, t: OrgTabelle) =>
  check(
    `${tabelle}_id_uuidv7`,
    sql`substring(${t.id}::text from 15 for 1) = '7'`,
  );

// Rollen nach Anforderung, Abschnitt 3.
export const rolle = pgEnum('rolle', ['mitarbeiter', 'bauleitung']);
export type Rolle = (typeof rolle.enumValues)[number];

export const organisation = pgTable('organisation', {
  id: id(),
  name: text('name').notNull(),
  anschrift: text('anschrift'),
  createdAt: zeitpunkt('created_at').notNull().defaultNow(),
});

// benutzer und einladung: Row-Level-Security in Migration 0003 (handgeschrieben).
export const benutzer = pgTable(
  'benutzer',
  {
    id: id(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organisation.id),
    email: text('email').notNull(),
    name: text('name').notNull(),
    rolle: rolle('rolle').notNull(),
    // Nichts wird physisch gelöscht (R-5.5): Deaktivieren über aktiv.
    aktiv: boolean('aktiv').notNull().default(true),
    letzterLogin: zeitpunkt('letzter_login'),
    // Argon2id-Hash (NF-9). NULL: Anmeldung nicht möglich.
    passwortHash: text('passwort_hash'),
  },
  // E-Mail global eindeutig, ohne Groß- und Kleinschreibung: Das Login findet
  // den Benutzer, bevor die Organisation bekannt ist.
  (t) => [
    uniqueIndex('benutzer_email_unique').on(sql`lower(${t.email})`),
    // Ziel der zusammengesetzten Fremdschlüssel (org_id, benutzer).
    orgSchluessel('benutzer', t),
  ],
);

export const einladung = pgTable('einladung', {
  id: id(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisation.id),
  email: text('email').notNull(),
  rolle: rolle('rolle').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  gueltigBis: zeitpunkt('gueltig_bis').notNull(),
  eingeloestAm: zeitpunkt('eingeloest_am'),
});

// --- Tagesbericht (AP-C) ---
// Row-Level-Security, Rechte und Rollenregeln: Migration 0008. Statuslogik: 0009.

// In der Anforderung nicht festgelegt; F-03 kennt nur das Archivieren.
export const projektStatus = pgEnum('projekt_status', ['aktiv', 'archiviert']);

// R-5.1. Für storniert gibt es noch keinen Übergang (F-11).
export const berichtStatus = pgEnum('bericht_status', [
  'entwurf',
  'freigegeben',
  'storniert',
]);

// F-16.
export const behinderungArt = pgEnum('behinderung_art', [
  'wetter',
  'leitungsfund',
  'lieferung',
  'genehmigung',
  'sonstiges',
]);

export const auftraggeber = pgTable(
  'auftraggeber',
  {
    id: id(),
    orgId: orgId(),
    name: text('name').notNull(),
    anschrift: text('anschrift'),
    kontaktName: text('kontakt_name'),
    kontaktEmail: text('kontakt_email'),
  },
  (t) => [orgSchluessel('auftraggeber', t), nurUuidv7('auftraggeber', t)],
);

export const projekt = pgTable(
  'projekt',
  {
    id: id(),
    orgId: orgId(),
    nummer: text('nummer').notNull(),
    name: text('name').notNull(),
    auftraggeberId: uuid('auftraggeber_id'),
    adresse: text('adresse'),
    startDatum: date('start_datum'),
    endDatum: date('end_datum'),
    status: projektStatus('status').notNull().default('aktiv'),
    archiviertAm: zeitpunkt('archiviert_am'),
  },
  (t) => [
    orgSchluessel('projekt', t),
    nurUuidv7('projekt', t),
    orgVerweis(
      'projekt_auftraggeber_fk',
      t.orgId,
      t.auftraggeberId,
      auftraggeber,
    ),
    check(
      'projekt_archiviert_am',
      sql`(${t.status} = 'archiviert') = (${t.archiviertAm} is not null)`,
    ),
  ],
);

export const mitarbeiter = pgTable(
  'mitarbeiter',
  {
    id: id(),
    orgId: orgId(),
    personalnummer: text('personalnummer').notNull(),
    name: text('name').notNull(),
    aktiv: boolean('aktiv').notNull().default(true),
  },
  (t) => [orgSchluessel('mitarbeiter', t), nurUuidv7('mitarbeiter', t)],
);

export const geraet = pgTable(
  'geraet',
  {
    id: id(),
    orgId: orgId(),
    kennung: text('kennung').notNull(),
    bezeichnung: text('bezeichnung').notNull(),
    aktiv: boolean('aktiv').notNull().default(true),
  },
  (t) => [orgSchluessel('geraet', t), nurUuidv7('geraet', t)],
);

export const tagesbericht = pgTable(
  'tagesbericht',
  {
    id: id(),
    orgId: orgId(),
    projektId: uuid('projekt_id').notNull(),
    berichtsdatum: date('berichtsdatum').notNull(),
    erfasstVon: uuid('erfasst_von').notNull(),
    wetterText: text('wetter_text'),
    temperaturC: numeric('temperatur_c', { precision: 4, scale: 1 }),
    bemerkung: text('bemerkung'),
    // Freitext für alles, was keine Behinderung ist (siehe bericht_behinderung).
    vorkommnisse: text('vorkommnisse'),
    status: berichtStatus('status').notNull().default('entwurf'),
    erstelltAm: zeitpunkt('erstellt_am').notNull().defaultNow(),
    // Setzt die Datenbank bei der Freigabe (Migration 0009).
    freigegebenAm: zeitpunkt('freigegeben_am'),
  },
  (t) => [
    orgSchluessel('tagesbericht', t),
    nurUuidv7('tagesbericht', t),
    orgVerweis('tagesbericht_projekt_fk', t.orgId, t.projektId, projekt),
    // Berichtsübersicht (F-09). org_id steht vorn, weil die RLS danach filtert.
    index('tagesbericht_datum_idx').on(t.orgId, t.berichtsdatum, t.id),
    index('tagesbericht_projekt_idx').on(
      t.orgId,
      t.projektId,
      t.berichtsdatum,
      t.id,
    ),
    index('tagesbericht_erfasser_idx').on(
      t.orgId,
      t.erfasstVon,
      t.berichtsdatum,
      t.id,
    ),
    orgVerweis('tagesbericht_erfasst_von_fk', t.orgId, t.erfasstVon, benutzer),
    check(
      'tagesbericht_freigegeben_am',
      sql`(${t.status} = 'entwurf') = (${t.freigegebenAm} is null)`,
    ),
  ],
);

// Gemeinsame Spalten der Berichtszeilen. Im Entwurf werden Zeilen nicht
// gelöscht, sondern als entfernt markiert (R-5.5). Anzeige und Auswertungen
// lesen die Sichten bericht_*_aktiv.
const zeile = () => ({
  id: id(),
  orgId: orgId(),
  tagesberichtId: uuid('tagesbericht_id').notNull(),
  entferntAm: zeitpunkt('entfernt_am'),
});

const zeileRegeln = (
  tabelle: string,
  t: OrgTabelle & { tagesberichtId: AnyPgColumn },
) => [
  nurUuidv7(tabelle, t),
  index(`${tabelle}_tagesbericht_idx`).on(t.orgId, t.tagesberichtId),
  orgVerweis(
    `${tabelle}_tagesbericht_fk`,
    t.orgId,
    t.tagesberichtId,
    tagesbericht,
  ),
];

const stunden = () => numeric('stunden', { precision: 4, scale: 2 }).notNull();

export const berichtStunde = pgTable(
  'bericht_stunde',
  {
    ...zeile(),
    mitarbeiterId: uuid('mitarbeiter_id').notNull(),
    taetigkeit: text('taetigkeit').notNull(),
    stunden: stunden(),
    zuschlagArt: text('zuschlag_art'),
  },
  (t) => [
    ...zeileRegeln('bericht_stunde', t),
    index('bericht_stunde_mitarbeiter_idx').on(t.orgId, t.mitarbeiterId),
    orgVerweis(
      'bericht_stunde_mitarbeiter_fk',
      t.orgId,
      t.mitarbeiterId,
      mitarbeiter,
    ),
  ],
);

export const berichtGeraet = pgTable(
  'bericht_geraet',
  {
    ...zeile(),
    geraetId: uuid('geraet_id').notNull(),
    stunden: stunden(),
  },
  (t) => [
    ...zeileRegeln('bericht_geraet', t),
    orgVerweis('bericht_geraet_geraet_fk', t.orgId, t.geraetId, geraet),
  ],
);

export const berichtMaterial = pgTable(
  'bericht_material',
  {
    ...zeile(),
    bezeichnung: text('bezeichnung').notNull(),
    menge: numeric('menge', { precision: 12, scale: 3 }).notNull(),
    einheit: text('einheit').notNull(),
  },
  (t) => zeileRegeln('bericht_material', t),
);

// Behinderungsnachweis (F-16). ausfallstunden ist die Dauer der Unterbrechung,
// Personenstunden rechnet die Datenbank (Dauer × Personen).
export const berichtBehinderung = pgTable(
  'bericht_behinderung',
  {
    ...zeile(),
    art: behinderungArt('art').notNull(),
    ausfallstunden: numeric('ausfallstunden', {
      precision: 4,
      scale: 2,
    }).notNull(),
    betroffenePersonen: integer('betroffene_personen').notNull(),
    beschreibung: text('beschreibung').notNull(),
  },
  (t) => [
    ...zeileRegeln('bericht_behinderung', t),
    check(
      'bericht_behinderung_ausfallstunden',
      sql`${t.ausfallstunden} > 0 and ${t.ausfallstunden} <= 24`,
    ),
    check('bericht_behinderung_personen', sql`${t.betroffenePersonen} >= 1`),
    check('bericht_behinderung_beschreibung', sql`${t.beschreibung} ~ '\\S'`),
  ],
);

// security_invoker: RLS und Rechte der abfragenden Rolle gelten.
const mitRls = { securityInvoker: true } as const;

export const berichtStundeAktiv = pgView('bericht_stunde_aktiv')
  .with(mitRls)
  .as((qb) =>
    qb.select().from(berichtStunde).where(isNull(berichtStunde.entferntAm)),
  );
export const berichtGeraetAktiv = pgView('bericht_geraet_aktiv')
  .with(mitRls)
  .as((qb) =>
    qb.select().from(berichtGeraet).where(isNull(berichtGeraet.entferntAm)),
  );
export const berichtMaterialAktiv = pgView('bericht_material_aktiv')
  .with(mitRls)
  .as((qb) =>
    qb.select().from(berichtMaterial).where(isNull(berichtMaterial.entferntAm)),
  );
export const berichtBehinderungAktiv = pgView('bericht_behinderung_aktiv')
  .with(mitRls)
  .as((qb) =>
    qb
      .select()
      .from(berichtBehinderung)
      .where(isNull(berichtBehinderung.entferntAm)),
  );

// NF-10. Die Anwendung darf nur lesen und anfügen. entitaet_id zeigt je nach
// entitaet auf verschiedene Tabellen und ist deshalb kein Fremdschlüssel.
export const auditEintrag = pgTable(
  'audit_eintrag',
  {
    id: id(),
    orgId: orgId(),
    entitaet: text('entitaet').notNull(),
    entitaetId: uuid('entitaet_id').notNull(),
    aktion: text('aktion').notNull(),
    benutzerId: uuid('benutzer_id').notNull(),
    zeitpunkt: zeitpunkt('zeitpunkt').notNull().defaultNow(),
    nutzdatenJson: jsonb('nutzdaten_json'),
  },
  (t) => [
    nurUuidv7('audit_eintrag', t),
    orgVerweis('audit_eintrag_benutzer_fk', t.orgId, t.benutzerId, benutzer),
  ],
);
