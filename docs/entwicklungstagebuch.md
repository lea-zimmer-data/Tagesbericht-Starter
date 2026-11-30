# Entwicklungstagebuch

## Block 1 – Fundament (04.11.2026)

- Datum: 2026-11-04
- Aufgabe: Fundament anlegen: CLAUDE.md (Agenten-Regeln), Devcontainer mit Node 20 und Postgres 16 (pgvector), Compose, .env.example, .gitignore, Doku.
- Vorschlag des Agenten: Compose-basierter Devcontainer mit den Diensten `app` (Node 20) und `db` (`pgvector/pgvector:pg16`); `.env` bleibt außerhalb von Git. Lint und Tests gibt es noch nicht.
- Meine Änderung: Anforderung v1.1 als docs/Anforderung.md abgelegt; `.env` im neuen Codespace von Hand angelegt, danach Rebuild, `db:5432` erreichbar.

## Block 2 – Gerüst (14.11.2026)

- Datum: 2026-11-14
- Aufgabe: Lauffähiges Gerüst aus Backend (Fastify, Drizzle) und Frontend (Vite, React) als npm-Workspaces-Monorepo; dazu fünf kleine Aufräumarbeiten (Tagebuch, README, Termin in der Anforderung, Devcontainer-Erweiterung, Umbenennung).
- Vorschlag des Agenten: Erst Plan, dann je ein kleiner Commit pro Schritt. Konfigurationsprüfung mit Zod, `GET /health` mit Datenbankcheck, erste Migration nur mit `CREATE EXTENSION vector`, Startseite ruft `/health` über den Vite-Proxy ab. Dev-Start ohne Zusatzabhängigkeit über Shell-Hintergrundprozesse.
- Meine Änderung: Auftrag um fünf Aufräumarbeiten ergänzt (Tagebuch, README, Endtermin 23.01.2027, Devcontainer-Erweiterung, Umbenennung). Plan gelesen und freigegeben. Abnahme selbst durchgeführt: Lint und Tests grün, Seite zeigt „Datenbank erreichbar“, Migration auf zurückgesetzter Datenbank mit Ergebnis plpgsql und vector. Für die Migrationsprüfung manuelle Freigabe gewählt, weil die Datenbank zurückgesetzt wird.

## Block 3 – Absicherung (14.11.2026)

- Datum: 2026-11-14
- Aufgabe: Automatische Prüfungen und Schutz vor eingecheckten Zugangsdaten: GitHub Actions, Pre-Commit-Hook, Dependabot, README; Tagebuch bereinigt.
- Vorschlag des Agenten: Hook ohne neue npm-Abhängigkeit über `core.hooksPath` und `.githooks/pre-commit`; gitleaks als fest versioniertes, per Prüfsumme geprüftes CLI-Binary (kein Lizenzschlüssel), installiert über `scripts/setup-dev.sh` im Devcontainer. CI mit Node 20 und pgvector-Dienst, gitleaks als CLI.
- Meine Änderung: Den Sicherheitstest im Prompt angepasst: erfundener Schlüssel, den gitleaks wirklich erkennt, weil Werte mit „EXAMPLE“ bewusst ausgenommen werden. Zusätzlich das Tagebuch bereinigen lassen (versehentlich eingefügter Pull-Request-Text). Pipeline im Pull Request war grün, danach gemergt. Alle Tests frei gegeben.

## Aufräumblock (17.11.2026)

- Datum: 2026-11-17
- Aufgabe: Aufräumen vor AP-B. KI-Anbieter in der Anforderung von Azure OpenAI (Entra ID) auf Mistral umstellen (La Plateforme, EU-Verarbeitung, Experiment-Tarif; neues Abnahmekriterium „eigene Schnittstelle“ bei F-15, NF-8 angepasst, neue NF-11 „kostenloser Tarif nur mit Demo-Daten“, Hinweis zur Vektorlänge bei `bericht_embedding`). Markdown-Formatierung der Anforderung wiederherstellen. Containerpfad auf `/workspaces/Tagesbericht-Starter` umstellen. Frontend-Test für die Health-Anzeige wieder einbauen, aber nur ohne schwere Abhängigkeiten.
- Vorschlag des Agenten: Erst Plan, dann je ein Commit pro Schritt. Formatierung per Skript umgestellt und den Wortlaut gegen die Vorfassung verglichen. Pfadänderung braucht „Rebuild Container“; das Volume `pgdata` bleibt erhalten. Frontend-Test ohne jsdom und Testing Library: Abruflogik als `loadHealthState` ausgelagert und mit gestubbtem `fetch` getestet, Anfangszustand über `renderToString`. Einzige Ergänzung ist `vitest` 4.1.12 im Frontend (schon im Lockfile). Grenze: Der Textwechsel nach dem Laden wird nicht im DOM geprüft. Für den Pull Request `gh` (fest versioniert, per Prüfsumme geprüft) nur im Container installiert, ohne Änderung am Repo. Für die Schritte 6 und 7 eigener kurzer Plan: Folge der Trigger-Änderung ist, dass ein Push auf einen Branch ohne Pull Request keine CI mehr startet.
- Meine Änderung: Plan ohne Änderungen freigegeben. Nach dem Blick auf die Pull-Request-Liste (zwei CI-Läufe pro PR, rote Dependabot-PRs für TypeScript 7 und vitest 5) den Block um zwei Schritte ergänzt: Dependabot ignoriert bei npm Hauptversionssprünge (Actions unverändert), und die CI läuft bei `push` nur noch auf `main`, bei `pull_request` für alle Branches.

## Block 4 – Mandanten-Grundlage (17.11.2026)

- Datum: 2026-11-17
- Aufgabe: Mandanten-Grundlage in der Datenbank (AP-B, R-4.2, R-5.5): Migrationen für `organisation`, `benutzer`, `einladung` mit UUIDv7; Row-Level-Security mit `ENABLE` und `FORCE` auf `benutzer` und `einladung`; getrennte Migrations- und Anwendungsrolle; Hilfsfunktion für den Mandantenkontext pro Transaktion; Isolationstests gegen die echte Datenbank; CI mit Migration vor den Tests.
- Vorschlag des Agenten: Erst Plan, dann je ein Commit pro Schritt, keine neuen Abhängigkeiten. Feste Rollennamen `tagesbericht_migration` (Eigentümerin) und `tagesbericht_app` (kein Superuser, kein BYPASSRLS, nur `SELECT`/`INSERT`/`UPDATE`, kein `DELETE`, keine Rechte auf `organisation`); Passwörter nur aus der Umgebung. Ein wiederholbares Skript `npm run db:rollen` richtet die Rollen als Superuser ein, gleich für Devcontainer, CI und die bestehende lokale Datenbank, ohne Volume-Reset. pgvector ist keine „trusted“ Erweiterung und wird deshalb dort angelegt. `uuidv7()` als SQL-Funktion, weil PostgreSQL 16 sie noch nicht mitbringt. Die Policy nutzt `nullif(current_setting('app.current_org', true), '')`, weil der Wert nach einer Transaktion auf derselben Verbindung `''` statt `NULL` ist. Compose gibt keine `DATABASE_URL` mehr in den App-Container, damit keine alte Superuser-URL die `.env` überdeckt. Gegenprobe lokal ohne Commit: Policy mit `USING (true)` lässt die 7 Isolationstests scheitern; ohne Policy verweigert RLS alles, schon die Testdaten lassen sich nicht anlegen.
- Meine Änderung: Plan ohne Änderungen freigegeben, einschließlich der offenen Punkte (`organisation` ohne RLS und ohne App-Rechte, `aktiv` nur bei `benutzer`, unique `(org_id, email)`, neue Rollen-URLs in der lokalen `.env` mit Zufallspasswörtern durch den Agenten).

## Block 5 – Anmeldung und Mandantenkontext (25.11.2026)

- Datum: 2026-11-25
- Aufgabe: Anmeldung mit E-Mail und Passwort (F-01, NF-9), Sitzung über ein sicheres Cookie, Mandantenkontext pro Request über `withOrg()`, Lesezugriff der Anwendung auf die eigene `organisation` per RLS, Demo-Skript `npm run seed`, minimale Anmeldeseite, Tests.
- Vorschlag des Agenten: Erst Plan, dann sieben kleine Commits. Bibliotheken: `argon2` 0.45.2 und `@fastify/secure-session` 8.4.2 (verschlüsseltes Cookie) statt `@node-rs/argon2` und `@fastify/session` mit Sitzungstabelle. Eine Sitzungstabelle müsste wie das Login vor Kenntnis der Organisation gelesen werden. E-Mail global eindeutig (eindeutiger Index auf `lower(email)`) statt Organisationswahl beim Login, weil die Anmeldeseite sonst die Mandanten preisgibt. Die Suche läuft über die Funktion `anmeldung_benutzer()` mit SECURITY DEFINER; sie gehört der neuen Rolle `tagesbericht_anmeldung` (ohne Login, eigene Policy nur für diese Rolle). `organisation` mit RLS ohne `FORCE`, damit die Migrationsrolle im Seed Organisationen anlegen kann; Benutzer legt der Seed als `tagesbericht_app` über `withOrg` an. Gefunden und behoben vor dem Commit: Nach `ALTER FUNCTION … OWNER` durfte die Migrationsrolle die Rechte nicht mehr ändern, `REVOKE … FROM PUBLIC` lief ohne Wirkung ins Leere (nur eine Warnung). Die Rechte werden jetzt vor dem Eigentümerwechsel gesetzt; ein Datenbanktest prüft die ACL. Grenzen: Ein kopiertes Cookie bleibt nach dem Abmelden bis zu 8 Stunden gültig. Folge für F-02: Eine Einladung an eine E-Mail aus einer anderen Organisation schlägt am eindeutigen Index fehl. Den Klicktest im Browser konnte der Agent nicht selbst machen (kein Browser im Container); geprüft hat er mit `curl` über den Vite-Proxy.
- Meine Änderung: Plan gelesen und freigegeben. Entschieden für `argon2` (Argon2id, NF-9) und `@fastify/secure-session` (verschlüsseltes Cookie, kein Sitzungsspeicher in der Datenbank). E-Mail-Eindeutigkeit: global eindeutig. Die Anmeldung findet den Benutzer über die Datenbankfunktion `anmeldung_benutzer(email)` (Migration 0005), die Row-Level-Security bleibt unverändert. Folge für F-02: Eine Einladung an eine E-Mail, die schon in einer anderen Organisation existiert, scheitert am eindeutigen Index. Abnahme selbst durchgeführt: Seed legt beide Demo-Organisationen an, Anmeldung zeigt Name, Rolle und Organisation, Lint und Tests grün. Abweichung vom Plan: Die CI bekommt keinen `SESSION_KEY`, weil die Tests ihren Schlüssel selbst erzeugen.

## Block 6 – Einladungen und Rollenprüfung (30.11.2026)

- Datum: 2026-11-30
- Aufgabe: Nutzer einladen (F-02) und Rollenprüfung: zwei Routen (einladen, einlösen), Token nur als Hash, 7 Tage gültig, einmal einlösbar, kein E-Mail-Versand; kleine Seiten zum Einladen und Einlösen; Tests mit steuerbarer Uhr.
- Vorschlag des Agenten: Erst Plan, dann kleine Commits, keine neuen Abhängigkeiten, keine Tabellenänderung. Rolle doppelt geprüft (R-3.1): 403 in der Anwendung und RESTRICTIVE-Policy über `app.current_benutzer` in Migration 0006; die Anwendung darf an `einladung` nur noch `eingeloest_am` ändern. Organisation beim Einlösen über `einladung_organisation()` nach dem Muster von `anmeldung_benutzer()`. Prüfen und Markieren in einem `UPDATE`, dadurch gelingt von zwei gleichzeitigen Versuchen nur einer. Eine gemeinsame Fehlermeldung für alle Fälle, auch bei vergebener E-Mail. Gegenprobe ohne Commit: Ablauf-, Rollen-, Sitzungs- und E-Mail-Prüfung einzeln entfernt, jeweils scheitern Tests. Ohne die Prüfung von `eingeloest_am` blieb zunächst alles grün, weil der eindeutige E-Mail-Index das zweite Einlösen mit abfing; dafür wurde ein eigener Test ergänzt. Grenzen: siehe README (Rückschluss und Konto unter fremder E-Mail durch die einladende Person, keine Rollen-Policy auf `benutzer`). Kein Klicktest im Browser; geprüft über den Vite-Proxy mit einem Skript.
- Meine Änderung:
