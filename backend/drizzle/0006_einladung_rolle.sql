-- Handgeschrieben (F-02, R-3.1). Drei Teile:
-- 1. Nur eine aktive Bauleitung darf Einladungen anlegen. Der Benutzer kommt aus
--    app.current_benutzer, gesetzt pro Transaktion wie app.current_org. Die
--    Policy ist RESTRICTIVE: Sie gilt zusätzlich zu einladung_mandant.
-- 2. Die Anwendung darf an einer Einladung nur eingeloest_am ändern. Sonst
--    ließe sich Teil 1 über UPDATE von rolle oder gueltig_bis umgehen.
-- 3. Beim Einlösen ist die Organisation noch unbekannt. Wie beim Login gibt es
--    dafür genau eine Funktion mit SECURITY DEFINER (siehe 0005). Sie liefert
--    nur die org_id zu einem exakt angegebenen Token-Hash.

-- Die Abfrage auf benutzer unterliegt selbst RLS, findet also nur Benutzer der
-- Organisation im Kontext. Ohne Benutzerkontext ist die Bedingung nie wahr.
CREATE POLICY einladung_nur_bauleitung ON einladung
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (EXISTS (
    SELECT 1 FROM benutzer b
    WHERE b.id = nullif(current_setting('app.current_benutzer', true), '')::uuid
      AND b.org_id = einladung.org_id
      AND b.rolle = 'bauleitung'
      AND b.aktiv
  ));
--> statement-breakpoint
REVOKE UPDATE ON einladung FROM tagesbericht_app;
--> statement-breakpoint
GRANT UPDATE (eingeloest_am) ON einladung TO tagesbericht_app;
--> statement-breakpoint

GRANT SELECT (org_id, token_hash) ON einladung TO tagesbericht_anmeldung;
--> statement-breakpoint
CREATE POLICY einladung_einloesen ON einladung
  FOR SELECT TO tagesbericht_anmeldung
  USING (true);
--> statement-breakpoint
CREATE FUNCTION einladung_organisation(p_token_hash text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT e.org_id
  FROM public.einladung e
  WHERE e.token_hash = p_token_hash;
$$;
--> statement-breakpoint
-- Rechte vor dem Eigentümerwechsel setzen, CREATE nur für diesen Schritt (0005).
REVOKE ALL ON FUNCTION einladung_organisation(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION einladung_organisation(text) TO tagesbericht_app;
--> statement-breakpoint
GRANT CREATE ON SCHEMA public TO tagesbericht_anmeldung;
--> statement-breakpoint
ALTER FUNCTION einladung_organisation(text) OWNER TO tagesbericht_anmeldung;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM tagesbericht_anmeldung;
