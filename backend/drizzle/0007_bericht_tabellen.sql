CREATE TYPE "public"."behinderung_art" AS ENUM('wetter', 'leitungsfund', 'lieferung', 'genehmigung', 'sonstiges');--> statement-breakpoint
CREATE TYPE "public"."bericht_status" AS ENUM('entwurf', 'freigegeben', 'storniert');--> statement-breakpoint
CREATE TYPE "public"."projekt_status" AS ENUM('aktiv', 'archiviert');--> statement-breakpoint
CREATE TABLE "audit_eintrag" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"org_id" uuid NOT NULL,
	"entitaet" text NOT NULL,
	"entitaet_id" uuid NOT NULL,
	"aktion" text NOT NULL,
	"benutzer_id" uuid NOT NULL,
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL,
	"nutzdaten_json" jsonb,
	CONSTRAINT "audit_eintrag_id_uuidv7" CHECK (substring("audit_eintrag"."id"::text from 15 for 1) = '7')
);
--> statement-breakpoint
CREATE TABLE "auftraggeber" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"org_id" uuid NOT NULL,
	"name" text NOT NULL,
	"anschrift" text,
	"kontakt_name" text,
	"kontakt_email" text,
	CONSTRAINT "auftraggeber_org_id_id_unique" UNIQUE("org_id","id"),
	CONSTRAINT "auftraggeber_id_uuidv7" CHECK (substring("auftraggeber"."id"::text from 15 for 1) = '7')
);
--> statement-breakpoint
CREATE TABLE "bericht_behinderung" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"org_id" uuid NOT NULL,
	"tagesbericht_id" uuid NOT NULL,
	"entfernt_am" timestamp with time zone,
	"art" "behinderung_art" NOT NULL,
	"ausfallstunden" numeric(4, 2) NOT NULL,
	"betroffene_personen" integer NOT NULL,
	"beschreibung" text NOT NULL,
	CONSTRAINT "bericht_behinderung_id_uuidv7" CHECK (substring("bericht_behinderung"."id"::text from 15 for 1) = '7'),
	CONSTRAINT "bericht_behinderung_ausfallstunden" CHECK ("bericht_behinderung"."ausfallstunden" > 0 and "bericht_behinderung"."ausfallstunden" <= 24),
	CONSTRAINT "bericht_behinderung_personen" CHECK ("bericht_behinderung"."betroffene_personen" >= 1),
	CONSTRAINT "bericht_behinderung_beschreibung" CHECK ("bericht_behinderung"."beschreibung" ~ '\S')
);
--> statement-breakpoint
CREATE TABLE "bericht_geraet" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"org_id" uuid NOT NULL,
	"tagesbericht_id" uuid NOT NULL,
	"entfernt_am" timestamp with time zone,
	"geraet_id" uuid NOT NULL,
	"stunden" numeric(4, 2) NOT NULL,
	CONSTRAINT "bericht_geraet_id_uuidv7" CHECK (substring("bericht_geraet"."id"::text from 15 for 1) = '7')
);
--> statement-breakpoint
CREATE TABLE "bericht_material" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"org_id" uuid NOT NULL,
	"tagesbericht_id" uuid NOT NULL,
	"entfernt_am" timestamp with time zone,
	"bezeichnung" text NOT NULL,
	"menge" numeric(12, 3) NOT NULL,
	"einheit" text NOT NULL,
	CONSTRAINT "bericht_material_id_uuidv7" CHECK (substring("bericht_material"."id"::text from 15 for 1) = '7')
);
--> statement-breakpoint
CREATE TABLE "bericht_stunde" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"org_id" uuid NOT NULL,
	"tagesbericht_id" uuid NOT NULL,
	"entfernt_am" timestamp with time zone,
	"mitarbeiter_id" uuid NOT NULL,
	"taetigkeit" text NOT NULL,
	"stunden" numeric(4, 2) NOT NULL,
	"zuschlag_art" text,
	CONSTRAINT "bericht_stunde_id_uuidv7" CHECK (substring("bericht_stunde"."id"::text from 15 for 1) = '7')
);
--> statement-breakpoint
CREATE TABLE "geraet" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"org_id" uuid NOT NULL,
	"kennung" text NOT NULL,
	"bezeichnung" text NOT NULL,
	"aktiv" boolean DEFAULT true NOT NULL,
	CONSTRAINT "geraet_org_id_id_unique" UNIQUE("org_id","id"),
	CONSTRAINT "geraet_id_uuidv7" CHECK (substring("geraet"."id"::text from 15 for 1) = '7')
);
--> statement-breakpoint
CREATE TABLE "mitarbeiter" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"org_id" uuid NOT NULL,
	"personalnummer" text NOT NULL,
	"name" text NOT NULL,
	"aktiv" boolean DEFAULT true NOT NULL,
	CONSTRAINT "mitarbeiter_org_id_id_unique" UNIQUE("org_id","id"),
	CONSTRAINT "mitarbeiter_id_uuidv7" CHECK (substring("mitarbeiter"."id"::text from 15 for 1) = '7')
);
--> statement-breakpoint
CREATE TABLE "projekt" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"org_id" uuid NOT NULL,
	"nummer" text NOT NULL,
	"name" text NOT NULL,
	"auftraggeber_id" uuid,
	"adresse" text,
	"start_datum" date,
	"end_datum" date,
	"status" "projekt_status" DEFAULT 'aktiv' NOT NULL,
	"archiviert_am" timestamp with time zone,
	CONSTRAINT "projekt_org_id_id_unique" UNIQUE("org_id","id"),
	CONSTRAINT "projekt_id_uuidv7" CHECK (substring("projekt"."id"::text from 15 for 1) = '7'),
	CONSTRAINT "projekt_archiviert_am" CHECK (("projekt"."status" = 'archiviert') = ("projekt"."archiviert_am" is not null))
);
--> statement-breakpoint
CREATE TABLE "tagesbericht" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"org_id" uuid NOT NULL,
	"projekt_id" uuid NOT NULL,
	"berichtsdatum" date NOT NULL,
	"erfasst_von" uuid NOT NULL,
	"wetter_text" text,
	"temperatur_c" numeric(4, 1),
	"bemerkung" text,
	"vorkommnisse" text,
	"status" "bericht_status" DEFAULT 'entwurf' NOT NULL,
	"erstellt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"freigegeben_am" timestamp with time zone,
	CONSTRAINT "tagesbericht_org_id_id_unique" UNIQUE("org_id","id"),
	CONSTRAINT "tagesbericht_id_uuidv7" CHECK (substring("tagesbericht"."id"::text from 15 for 1) = '7'),
	CONSTRAINT "tagesbericht_freigegeben_am" CHECK (("tagesbericht"."status" = 'entwurf') = ("tagesbericht"."freigegeben_am" is null))
);
--> statement-breakpoint
-- Von Hand nach vorn gezogen: Die Fremdschlüssel unten verweisen darauf.
ALTER TABLE "benutzer" ADD CONSTRAINT "benutzer_org_id_id_unique" UNIQUE("org_id","id");--> statement-breakpoint
ALTER TABLE "audit_eintrag" ADD CONSTRAINT "audit_eintrag_org_id_organisation_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_eintrag" ADD CONSTRAINT "audit_eintrag_benutzer_fk" FOREIGN KEY ("org_id","benutzer_id") REFERENCES "public"."benutzer"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auftraggeber" ADD CONSTRAINT "auftraggeber_org_id_organisation_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bericht_behinderung" ADD CONSTRAINT "bericht_behinderung_org_id_organisation_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bericht_behinderung" ADD CONSTRAINT "bericht_behinderung_tagesbericht_fk" FOREIGN KEY ("org_id","tagesbericht_id") REFERENCES "public"."tagesbericht"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bericht_geraet" ADD CONSTRAINT "bericht_geraet_org_id_organisation_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bericht_geraet" ADD CONSTRAINT "bericht_geraet_tagesbericht_fk" FOREIGN KEY ("org_id","tagesbericht_id") REFERENCES "public"."tagesbericht"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bericht_geraet" ADD CONSTRAINT "bericht_geraet_geraet_fk" FOREIGN KEY ("org_id","geraet_id") REFERENCES "public"."geraet"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bericht_material" ADD CONSTRAINT "bericht_material_org_id_organisation_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bericht_material" ADD CONSTRAINT "bericht_material_tagesbericht_fk" FOREIGN KEY ("org_id","tagesbericht_id") REFERENCES "public"."tagesbericht"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bericht_stunde" ADD CONSTRAINT "bericht_stunde_org_id_organisation_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bericht_stunde" ADD CONSTRAINT "bericht_stunde_tagesbericht_fk" FOREIGN KEY ("org_id","tagesbericht_id") REFERENCES "public"."tagesbericht"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bericht_stunde" ADD CONSTRAINT "bericht_stunde_mitarbeiter_fk" FOREIGN KEY ("org_id","mitarbeiter_id") REFERENCES "public"."mitarbeiter"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "geraet" ADD CONSTRAINT "geraet_org_id_organisation_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mitarbeiter" ADD CONSTRAINT "mitarbeiter_org_id_organisation_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projekt" ADD CONSTRAINT "projekt_org_id_organisation_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projekt" ADD CONSTRAINT "projekt_auftraggeber_fk" FOREIGN KEY ("org_id","auftraggeber_id") REFERENCES "public"."auftraggeber"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tagesbericht" ADD CONSTRAINT "tagesbericht_org_id_organisation_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tagesbericht" ADD CONSTRAINT "tagesbericht_projekt_fk" FOREIGN KEY ("org_id","projekt_id") REFERENCES "public"."projekt"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tagesbericht" ADD CONSTRAINT "tagesbericht_erfasst_von_fk" FOREIGN KEY ("org_id","erfasst_von") REFERENCES "public"."benutzer"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE VIEW "public"."bericht_behinderung_aktiv" WITH (security_invoker = true) AS (select "id", "org_id", "tagesbericht_id", "entfernt_am", "art", "ausfallstunden", "betroffene_personen", "beschreibung" from "bericht_behinderung" where "bericht_behinderung"."entfernt_am" is null);--> statement-breakpoint
CREATE VIEW "public"."bericht_geraet_aktiv" WITH (security_invoker = true) AS (select "id", "org_id", "tagesbericht_id", "entfernt_am", "geraet_id", "stunden" from "bericht_geraet" where "bericht_geraet"."entfernt_am" is null);--> statement-breakpoint
CREATE VIEW "public"."bericht_material_aktiv" WITH (security_invoker = true) AS (select "id", "org_id", "tagesbericht_id", "entfernt_am", "bezeichnung", "menge", "einheit" from "bericht_material" where "bericht_material"."entfernt_am" is null);--> statement-breakpoint
CREATE VIEW "public"."bericht_stunde_aktiv" WITH (security_invoker = true) AS (select "id", "org_id", "tagesbericht_id", "entfernt_am", "mitarbeiter_id", "taetigkeit", "stunden", "zuschlag_art" from "bericht_stunde" where "bericht_stunde"."entfernt_am" is null);