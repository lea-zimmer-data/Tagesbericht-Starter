-- Handgeschrieben. Row-Level-Security, Rollenregeln und Rechte für AP-C.
-- - Mandant: PERMISSIVE-Policy <tabelle>_mandant gegen app.current_org (wie 0003).
-- - Rolle (R-3.1): RESTRICTIVE-Policies über app.current_benutzer (wie 0006). Sie
--   gelten zusätzlich zur Mandanten-Policy.
-- - Wann geändert werden darf (Status), regeln die Trigger in 0009.
-- Die Funktionen stehen als (SELECT f()) in den Policies, damit sie je Abfrage
-- nur einmal laufen. Sie laufen mit den Rechten der abfragenden Rolle.

CREATE FUNCTION kontext_org() RETURNS uuid
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT nullif(current_setting('app.current_org', true), '')::uuid;
$$;
--> statement-breakpoint
-- Nur ein aktiver Benutzer der Organisation im Kontext, sonst NULL. Die Abfrage
-- auf benutzer unterliegt selbst RLS.
CREATE FUNCTION kontext_benutzer() RETURNS uuid
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT b.id FROM public.benutzer b
  WHERE b.id = nullif(current_setting('app.current_benutzer', true), '')::uuid
    AND b.org_id = public.kontext_org()
    AND b.aktiv;
$$;
--> statement-breakpoint
CREATE FUNCTION kontext_ist_bauleitung() RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.benutzer b
    WHERE b.id = public.kontext_benutzer() AND b.rolle = 'bauleitung'
  );
$$;
--> statement-breakpoint
-- Alle Tabellen: Mandantentrennung, auch für die Eigentümerin (FORCE).
ALTER TABLE auftraggeber ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE auftraggeber FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY auftraggeber_mandant ON auftraggeber
  USING (org_id = (SELECT kontext_org()))
  WITH CHECK (org_id = (SELECT kontext_org()));
--> statement-breakpoint
ALTER TABLE projekt ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE projekt FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY projekt_mandant ON projekt
  USING (org_id = (SELECT kontext_org()))
  WITH CHECK (org_id = (SELECT kontext_org()));
--> statement-breakpoint
ALTER TABLE mitarbeiter ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE mitarbeiter FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY mitarbeiter_mandant ON mitarbeiter
  USING (org_id = (SELECT kontext_org()))
  WITH CHECK (org_id = (SELECT kontext_org()));
--> statement-breakpoint
ALTER TABLE geraet ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE geraet FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY geraet_mandant ON geraet
  USING (org_id = (SELECT kontext_org()))
  WITH CHECK (org_id = (SELECT kontext_org()));
--> statement-breakpoint
ALTER TABLE tagesbericht ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tagesbericht FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tagesbericht_mandant ON tagesbericht
  USING (org_id = (SELECT kontext_org()))
  WITH CHECK (org_id = (SELECT kontext_org()));
--> statement-breakpoint
ALTER TABLE bericht_stunde ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE bericht_stunde FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY bericht_stunde_mandant ON bericht_stunde
  USING (org_id = (SELECT kontext_org()))
  WITH CHECK (org_id = (SELECT kontext_org()));
--> statement-breakpoint
ALTER TABLE bericht_geraet ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE bericht_geraet FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY bericht_geraet_mandant ON bericht_geraet
  USING (org_id = (SELECT kontext_org()))
  WITH CHECK (org_id = (SELECT kontext_org()));
--> statement-breakpoint
ALTER TABLE bericht_material ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE bericht_material FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY bericht_material_mandant ON bericht_material
  USING (org_id = (SELECT kontext_org()))
  WITH CHECK (org_id = (SELECT kontext_org()));
--> statement-breakpoint
ALTER TABLE bericht_behinderung ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE bericht_behinderung FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY bericht_behinderung_mandant ON bericht_behinderung
  USING (org_id = (SELECT kontext_org()))
  WITH CHECK (org_id = (SELECT kontext_org()));
--> statement-breakpoint
ALTER TABLE audit_eintrag ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE audit_eintrag FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY audit_eintrag_mandant ON audit_eintrag
  USING (org_id = (SELECT kontext_org()))
  WITH CHECK (org_id = (SELECT kontext_org()));
--> statement-breakpoint

-- Stammdaten: lesen alle der Organisation, schreiben nur die Bauleitung.
CREATE POLICY auftraggeber_anlegen ON auftraggeber
  AS RESTRICTIVE FOR INSERT
  WITH CHECK ((SELECT kontext_ist_bauleitung()));
--> statement-breakpoint
CREATE POLICY auftraggeber_aendern ON auftraggeber
  AS RESTRICTIVE FOR UPDATE
  USING ((SELECT kontext_ist_bauleitung()))
  WITH CHECK ((SELECT kontext_ist_bauleitung()));
--> statement-breakpoint
CREATE POLICY projekt_anlegen ON projekt
  AS RESTRICTIVE FOR INSERT
  WITH CHECK ((SELECT kontext_ist_bauleitung()));
--> statement-breakpoint
CREATE POLICY projekt_aendern ON projekt
  AS RESTRICTIVE FOR UPDATE
  USING ((SELECT kontext_ist_bauleitung()))
  WITH CHECK ((SELECT kontext_ist_bauleitung()));
--> statement-breakpoint
CREATE POLICY mitarbeiter_anlegen ON mitarbeiter
  AS RESTRICTIVE FOR INSERT
  WITH CHECK ((SELECT kontext_ist_bauleitung()));
--> statement-breakpoint
CREATE POLICY mitarbeiter_aendern ON mitarbeiter
  AS RESTRICTIVE FOR UPDATE
  USING ((SELECT kontext_ist_bauleitung()))
  WITH CHECK ((SELECT kontext_ist_bauleitung()));
--> statement-breakpoint
CREATE POLICY geraet_anlegen ON geraet
  AS RESTRICTIVE FOR INSERT
  WITH CHECK ((SELECT kontext_ist_bauleitung()));
--> statement-breakpoint
CREATE POLICY geraet_aendern ON geraet
  AS RESTRICTIVE FOR UPDATE
  USING ((SELECT kontext_ist_bauleitung()))
  WITH CHECK ((SELECT kontext_ist_bauleitung()));
--> statement-breakpoint

-- Berichte: Mitarbeiter nur eigene, Bauleitung liest alle. Schreiben nur eigene,
-- auch für die Bauleitung.
CREATE POLICY tagesbericht_lesen ON tagesbericht
  AS RESTRICTIVE FOR SELECT
  USING (erfasst_von = (SELECT kontext_benutzer())
    OR (SELECT kontext_ist_bauleitung()));
--> statement-breakpoint
CREATE POLICY tagesbericht_anlegen ON tagesbericht
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (erfasst_von = (SELECT kontext_benutzer()));
--> statement-breakpoint
CREATE POLICY tagesbericht_aendern ON tagesbericht
  AS RESTRICTIVE FOR UPDATE
  USING (erfasst_von = (SELECT kontext_benutzer()))
  WITH CHECK (erfasst_von = (SELECT kontext_benutzer()));
--> statement-breakpoint

-- Zeilen: sichtbar, wenn der Bericht sichtbar ist (die Unterabfrage unterliegt der
-- RLS von tagesbericht). Schreiben nur im eigenen Bericht.
CREATE POLICY bericht_stunde_lesen ON bericht_stunde
  AS RESTRICTIVE FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_stunde.org_id AND b.id = bericht_stunde.tagesbericht_id
  ));
--> statement-breakpoint
CREATE POLICY bericht_stunde_anlegen ON bericht_stunde
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_stunde.org_id AND b.id = bericht_stunde.tagesbericht_id
      AND b.erfasst_von = (SELECT kontext_benutzer())
  ));
--> statement-breakpoint
CREATE POLICY bericht_stunde_aendern ON bericht_stunde
  AS RESTRICTIVE FOR UPDATE
  USING (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_stunde.org_id AND b.id = bericht_stunde.tagesbericht_id
      AND b.erfasst_von = (SELECT kontext_benutzer())
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_stunde.org_id AND b.id = bericht_stunde.tagesbericht_id
      AND b.erfasst_von = (SELECT kontext_benutzer())
  ));
--> statement-breakpoint
CREATE POLICY bericht_geraet_lesen ON bericht_geraet
  AS RESTRICTIVE FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_geraet.org_id AND b.id = bericht_geraet.tagesbericht_id
  ));
--> statement-breakpoint
CREATE POLICY bericht_geraet_anlegen ON bericht_geraet
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_geraet.org_id AND b.id = bericht_geraet.tagesbericht_id
      AND b.erfasst_von = (SELECT kontext_benutzer())
  ));
--> statement-breakpoint
CREATE POLICY bericht_geraet_aendern ON bericht_geraet
  AS RESTRICTIVE FOR UPDATE
  USING (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_geraet.org_id AND b.id = bericht_geraet.tagesbericht_id
      AND b.erfasst_von = (SELECT kontext_benutzer())
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_geraet.org_id AND b.id = bericht_geraet.tagesbericht_id
      AND b.erfasst_von = (SELECT kontext_benutzer())
  ));
--> statement-breakpoint
CREATE POLICY bericht_material_lesen ON bericht_material
  AS RESTRICTIVE FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_material.org_id AND b.id = bericht_material.tagesbericht_id
  ));
--> statement-breakpoint
CREATE POLICY bericht_material_anlegen ON bericht_material
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_material.org_id AND b.id = bericht_material.tagesbericht_id
      AND b.erfasst_von = (SELECT kontext_benutzer())
  ));
--> statement-breakpoint
CREATE POLICY bericht_material_aendern ON bericht_material
  AS RESTRICTIVE FOR UPDATE
  USING (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_material.org_id AND b.id = bericht_material.tagesbericht_id
      AND b.erfasst_von = (SELECT kontext_benutzer())
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_material.org_id AND b.id = bericht_material.tagesbericht_id
      AND b.erfasst_von = (SELECT kontext_benutzer())
  ));
--> statement-breakpoint
CREATE POLICY bericht_behinderung_lesen ON bericht_behinderung
  AS RESTRICTIVE FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_behinderung.org_id AND b.id = bericht_behinderung.tagesbericht_id
  ));
--> statement-breakpoint
CREATE POLICY bericht_behinderung_anlegen ON bericht_behinderung
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_behinderung.org_id AND b.id = bericht_behinderung.tagesbericht_id
      AND b.erfasst_von = (SELECT kontext_benutzer())
  ));
--> statement-breakpoint
CREATE POLICY bericht_behinderung_aendern ON bericht_behinderung
  AS RESTRICTIVE FOR UPDATE
  USING (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_behinderung.org_id AND b.id = bericht_behinderung.tagesbericht_id
      AND b.erfasst_von = (SELECT kontext_benutzer())
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM tagesbericht b
    WHERE b.org_id = bericht_behinderung.org_id AND b.id = bericht_behinderung.tagesbericht_id
      AND b.erfasst_von = (SELECT kontext_benutzer())
  ));
--> statement-breakpoint

-- Audit (NF-10): nur im eigenen Namen und ohne Rückdatieren. Lesen wie bei den
-- Berichten, denn nutzdaten_json kann Berichtsinhalte enthalten.
CREATE POLICY audit_eintrag_lesen ON audit_eintrag
  AS RESTRICTIVE FOR SELECT
  USING (benutzer_id = (SELECT kontext_benutzer())
    OR (SELECT kontext_ist_bauleitung()));
--> statement-breakpoint
CREATE POLICY audit_eintrag_anlegen ON audit_eintrag
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (benutzer_id = (SELECT kontext_benutzer()) AND zeitpunkt = now());
--> statement-breakpoint

-- Rechte der Anwendung: kein DELETE (R-5.5). UPDATE nur auf fachliche Spalten;
-- id, org_id, tagesbericht_id, erfasst_von, erstellt_am und freigegeben_am sind
-- für die Anwendung unveränderlich. audit_eintrag ohne UPDATE.
GRANT SELECT, INSERT ON
  auftraggeber,
  projekt,
  mitarbeiter,
  geraet,
  tagesbericht,
  bericht_stunde,
  bericht_geraet,
  bericht_material,
  bericht_behinderung,
  audit_eintrag
TO tagesbericht_app;
--> statement-breakpoint
GRANT UPDATE (name, anschrift, kontakt_name, kontakt_email)
  ON auftraggeber TO tagesbericht_app;
--> statement-breakpoint
GRANT UPDATE (nummer, name, auftraggeber_id, adresse, start_datum, end_datum, status, archiviert_am)
  ON projekt TO tagesbericht_app;
--> statement-breakpoint
GRANT UPDATE (personalnummer, name, aktiv)
  ON mitarbeiter TO tagesbericht_app;
--> statement-breakpoint
GRANT UPDATE (kennung, bezeichnung, aktiv)
  ON geraet TO tagesbericht_app;
--> statement-breakpoint
GRANT UPDATE (projekt_id, berichtsdatum, wetter_text, temperatur_c, bemerkung, vorkommnisse, status)
  ON tagesbericht TO tagesbericht_app;
--> statement-breakpoint
GRANT UPDATE (mitarbeiter_id, taetigkeit, stunden, zuschlag_art, entfernt_am)
  ON bericht_stunde TO tagesbericht_app;
--> statement-breakpoint
GRANT UPDATE (geraet_id, stunden, entfernt_am)
  ON bericht_geraet TO tagesbericht_app;
--> statement-breakpoint
GRANT UPDATE (bezeichnung, menge, einheit, entfernt_am)
  ON bericht_material TO tagesbericht_app;
--> statement-breakpoint
GRANT UPDATE (art, ausfallstunden, betroffene_personen, beschreibung, entfernt_am)
  ON bericht_behinderung TO tagesbericht_app;
--> statement-breakpoint
GRANT SELECT ON
  bericht_stunde_aktiv,
  bericht_geraet_aktiv,
  bericht_material_aktiv,
  bericht_behinderung_aktiv
TO tagesbericht_app;
