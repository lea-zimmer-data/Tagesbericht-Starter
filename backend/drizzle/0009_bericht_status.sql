-- Handgeschrieben. Statuslogik (R-5.1): nur entwurf -> freigegeben. storniert gibt
-- es als Wert, aber noch ohne Übergang (F-11). Freigegebene Berichte und ihre
-- Zeilen sind eingefroren. Verstöße melden SQLSTATE TB001, damit die API sie von
-- anderen Fehlern unterscheiden kann (F-05: HTTP 409).
-- Wer schreiben darf, regeln die Policies in 0008.

CREATE FUNCTION tagesbericht_status_pruefen() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'entwurf' THEN
      RAISE EXCEPTION 'Ein neuer Bericht muss ein Entwurf sein'
        USING ERRCODE = 'TB001';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status <> 'entwurf' THEN
    RAISE EXCEPTION 'Bericht ist nicht mehr änderbar (Status %)', OLD.status
      USING ERRCODE = 'TB001';
  END IF;
  IF NEW.status = 'freigegeben' THEN
    NEW.freigegeben_am := now();
  ELSIF NEW.status <> 'entwurf' THEN
    RAISE EXCEPTION 'Übergang von % nach % ist nicht erlaubt', OLD.status, NEW.status
      USING ERRCODE = 'TB001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tagesbericht_status
  BEFORE INSERT OR UPDATE ON tagesbericht
  FOR EACH ROW EXECUTE FUNCTION tagesbericht_status_pruefen();
--> statement-breakpoint

-- FOR SHARE sperrt den Bericht gegen eine gleichzeitige Freigabe: Sonst könnte
-- eine Zeile noch in einen gerade freigegebenen Bericht gelangen. Findet die
-- Abfrage keinen Bericht, ist er nicht der eigene; das lehnen Policy oder
-- Fremdschlüssel ab.
CREATE FUNCTION bericht_zeile_pruefen() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  aktueller_status public.bericht_status;
BEGIN
  SELECT b.status INTO aktueller_status
  FROM public.tagesbericht b
  WHERE b.org_id = NEW.org_id AND b.id = NEW.tagesbericht_id
  FOR SHARE;

  IF aktueller_status <> 'entwurf' THEN
    RAISE EXCEPTION 'Bericht ist nicht mehr änderbar (Status %)', aktueller_status
      USING ERRCODE = 'TB001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER bericht_stunde_status
  BEFORE INSERT OR UPDATE ON bericht_stunde
  FOR EACH ROW EXECUTE FUNCTION bericht_zeile_pruefen();
--> statement-breakpoint
CREATE TRIGGER bericht_geraet_status
  BEFORE INSERT OR UPDATE ON bericht_geraet
  FOR EACH ROW EXECUTE FUNCTION bericht_zeile_pruefen();
--> statement-breakpoint
CREATE TRIGGER bericht_material_status
  BEFORE INSERT OR UPDATE ON bericht_material
  FOR EACH ROW EXECUTE FUNCTION bericht_zeile_pruefen();
--> statement-breakpoint
CREATE TRIGGER bericht_behinderung_status
  BEFORE INSERT OR UPDATE ON bericht_behinderung
  FOR EACH ROW EXECUTE FUNCTION bericht_zeile_pruefen();
