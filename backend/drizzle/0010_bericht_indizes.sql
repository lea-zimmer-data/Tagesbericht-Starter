CREATE INDEX "bericht_behinderung_tagesbericht_idx" ON "bericht_behinderung" USING btree ("org_id","tagesbericht_id");--> statement-breakpoint
CREATE INDEX "bericht_geraet_tagesbericht_idx" ON "bericht_geraet" USING btree ("org_id","tagesbericht_id");--> statement-breakpoint
CREATE INDEX "bericht_material_tagesbericht_idx" ON "bericht_material" USING btree ("org_id","tagesbericht_id");--> statement-breakpoint
CREATE INDEX "bericht_stunde_tagesbericht_idx" ON "bericht_stunde" USING btree ("org_id","tagesbericht_id");--> statement-breakpoint
CREATE INDEX "bericht_stunde_mitarbeiter_idx" ON "bericht_stunde" USING btree ("org_id","mitarbeiter_id");--> statement-breakpoint
CREATE INDEX "tagesbericht_datum_idx" ON "tagesbericht" USING btree ("org_id","berichtsdatum","id");--> statement-breakpoint
CREATE INDEX "tagesbericht_projekt_idx" ON "tagesbericht" USING btree ("org_id","projekt_id","berichtsdatum","id");--> statement-breakpoint
CREATE INDEX "tagesbericht_erfasser_idx" ON "tagesbericht" USING btree ("org_id","erfasst_von","berichtsdatum","id");