# Tagesbericht-Starter

Machbarkeitsnachweis und Referenzdemo für einen digitalen Tagesbericht auf Baustellen, kein fertiges Produkt. Die Demo zeigt einen Ablauf von der Eingabe auf der Baustelle bis zur Auswertung: Tagesbericht mit Berechtigungen und Behinderungsübersicht, getrennt nach Firmen. Verwendet werden ausschließlich erfundene Demo-Daten, keine Echtdaten.

Stack: TypeScript, React (Vite), Fastify, Drizzle, PostgreSQL 16 mit pgvector, Vitest.

## Was die Demo kann

- **Tagesbericht erfassen** (F-05): Baustelle, Datum, Wetter, Stunden je Person, Geräte, Material, Vorkommnisse, Bemerkung und Behinderungen; für das Smartphone gedacht. Eingaben bleiben bei Fehlern erhalten, Meldungen stehen am Feld.
- **Freigeben**: Danach ist der Bericht eingefroren. Die Datenbank lehnt jede Änderung ab, nicht nur die Oberfläche.
- **Berichtsliste mit Filtern** (F-09): Baustelle, Zeitraum, Mitarbeiter, Status; je Eintrag Stundensumme und Zahl der Behinderungen.
- **Behinderungsübersicht** (F-16): Summen je Art, Diagramm der Ausfallstunden, jede Zeile führt zum Originalbericht. Es zählen nur freigegebene Berichte; die Summen rechnet die Datenbank.
- **Rollen und Firmen getrennt** (R-3.1, R-4): Mitarbeiter sehen nur eigene Berichte, die Bauleitung alle ihrer Firma, keine Firma sieht Daten einer anderen. Erzwungen in der Datenbank (Row Level Security) und je Route automatisch getestet.
- **Anmeldung und Einladungen** (F-01, F-02): Demo-Konten per Skript, Einladungen durch die Bauleitung.

## Demo in 5 Minuten

Ablauf mit Klickschritten: [docs/demo.md](docs/demo.md). Wie weit die Anforderungen erfüllt sind, mit Belegen: [docs/abnahme.md](docs/abnahme.md).

## Bekannte Grenzen

- Kein Bildschirm zur Pflege von Projekten (F-03) und Stammdaten (F-04); beides kommt aus `npm run seed`.
- Kein Stornieren und Korrigieren freigegebener Berichte (F-11).
- Keine Zuordnung von Mitarbeitern zu Projekten: Mitarbeiter sehen alle Baustellen ihrer Firma.
- Kein PDF, kein Export, keine Fotos und keine Unterschrift.
- Hash-Kette und Integritätsprüfung zurückgestellt (F-12, R-5.2, R-5.3). Zugesagt ist nur: nach der Freigabe in der Anwendung nicht mehr änderbar.
- Keine Rollen-Policy auf `benutzer` (bekannte Lücke zu R-3.1): Dort trennt die Datenbank nur nach Firma, nicht nach Rolle.
- KI-Suche (F-15) noch nicht gebaut. Offline-Betrieb (AP-G) optional und nicht gebaut.

Weitere Einzelheiten stehen unten bei den jeweiligen Abschnitten.

## Voraussetzungen

- GitHub-Konto mit Codespaces, oder lokal Docker und VS Code mit der Erweiterung „Dev Containers“.
- Alles Weitere (Node 20, PostgreSQL 16 mit pgvector) liefert der Devcontainer.

## Start in wenigen Schritten

1. Repository in einem Codespace öffnen (oder lokal im Devcontainer). Beim Erstellen läuft `scripts/setup-dev.sh`: Es installiert gitleaks, aktiviert den Pre-Commit-Hook und führt `npm ci` aus. Ohne `.env` meldet es „HINWEIS: .env fehlt“; das ist beim ersten Start so gewollt.
2. Vorlage kopieren und Platzhalter ersetzen:
   ```bash
   cp .env.example .env
   ```
   Drei Passwörter frei wählen (sie gelten nur für die lokale Demo-Datenbank): Admin (`POSTGRES_USER`, `POSTGRES_PASSWORD`, gleich in `DATABASE_ADMIN_URL`), Migrationsrolle (`DATABASE_MIGRATION_URL`) und Anwendungsrolle (`DATABASE_URL`). Die Rollennamen `tagesbericht_migration` und `tagesbericht_app` bleiben unverändert. Dazu einen `SESSION_KEY` erzeugen (Befehl steht in `.env.example`). Für die Demo empfiehlt sich `DEMO_PASSWORT` (mindestens 12 Zeichen), dann gilt ein Passwort für alle Demo-Konten.
3. Die Datenbank übernimmt `POSTGRES_*` nur beim allerersten Anlegen. Weil `.env` erst nach dem Start entsteht, jetzt einmal „Rebuild Container“ ausführen (Befehlspalette: „Codespaces: Rebuild Container“). Danach richtet `setup-dev.sh` Rollen und Migrationen selbst ein.
4. Rollen einrichten und Migrationen ausführen (beides wiederholbar, nach dem Rebuild schon erledigt):
   ```bash
   npm run db:rollen -w backend
   npm run db:migrate -w backend
   ```
5. Demo-Daten anlegen (wiederholbar; je Organisation Auftraggeber, drei Baustellen, Mitarbeiter und Geräte):
   ```bash
   npm run seed
   ```
   Das Skript gibt E-Mail-Adressen und Passwörter der Demo-Benutzer einmal auf der Konsole aus. Ist `DEMO_PASSWORT` gesetzt, gilt dieses Passwort für alle, sonst erzeugt jeder Lauf neue Zufallspasswörter.
   Danach 300 erfundene Berichte (September bis November 2026, sechs Baustellen, teils mit Behinderungen):
   ```bash
   npm run seed:berichte
   ```
   Wiederholbar ohne Dubletten und mit festem Startwert, setzt keine Passwörter zurück. Läuft als Anwendungsrolle unter allen Datenbankregeln; freigegebene Berichte lassen sich danach nicht mehr ändern.
6. Anwendung starten:
   ```bash
   npm run dev
   ```
7. Im Codespace den Reiter „Ports“ öffnen und bei Port 5173 auf das Weltkugel-Symbol klicken; lokal `http://localhost:5173`. Es erscheint die Anmeldeseite. Mit einem Demo-Konto anmelden. Das Backend antwortet unter `http://localhost:3000/health`, Vite leitet `/health` und `/api` dorthin weiter. Die Adresse `*.app.github.dev` ist in `frontend/vite.config.ts` freigegeben; ohne das antwortet Vite mit „Blocked request“.

Ohne Codespaces (Devcontainer lokal, aber ohne automatisches Setup): einmal `bash scripts/setup-dev.sh` ausführen.

## Projektstruktur

| Pfad                                   | Inhalt                                                                        |
| -------------------------------------- | ----------------------------------------------------------------------------- |
| `backend/`                             | Fastify-Server, Drizzle-Schema, SQL-Migrationen, Tests                        |
| `frontend/`                            | React-Oberfläche mit Vite                                                     |
| `docs/`                                | Anforderung, Demo-Ablauf, Abnahme gegen die Anforderung, Entwicklungstagebuch |
| `.githooks/`                           | Pre-Commit-Hook                                                               |
| `scripts/`                             | Einrichtung (`setup-dev.sh`) und gitleaks-Installation                        |
| `.github/`                             | CI-Workflow und Dependabot-Konfiguration                                      |
| `.devcontainer/`, `docker-compose.yml` | Entwicklungsumgebung mit PostgreSQL                                           |

## Mandantentrennung

### Datenbankrollen

| Rolle                    | Zweck                                              | Rechte                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Admin (`POSTGRES_USER`)  | Superuser des Containers                           | nur `npm run db:rollen`                                                                                                                                                                                                                                                                                                                                      |
| `tagesbericht_migration` | Eigentümerin von Datenbank und Tabellen            | Migrationen, legt in `npm run seed` die Organisationen an; unterliegt außer bei `organisation` wegen `FORCE ROW LEVEL SECURITY` ebenfalls den Policies                                                                                                                                                                                                       |
| `tagesbericht_app`       | einzige Rolle der Anwendung (`DATABASE_URL`)       | kein Superuser, kein BYPASSRLS; `SELECT`, `INSERT`, `UPDATE` auf `benutzer`; `SELECT`, `INSERT` (nur Bauleitung) und `UPDATE` nur von `eingeloest_am` auf `einladung`; kein `DELETE`; nur `SELECT` auf `organisation`; Stammdaten und Berichte: siehe „Tagesbericht: Rollen und Status“; `EXECUTE` auf `anmeldung_benutzer()` und `einladung_organisation()` |
| `tagesbericht_anmeldung` | Eigentümerin der beiden Suchfunktionen, ohne Login | `SELECT` auf die Spalten `id`, `org_id`, `email`, `passwort_hash`, `aktiv` von `benutzer` sowie `org_id`, `token_hash` von `einladung`, eigene Policies nur für diese Rolle                                                                                                                                                                                  |

### Mandantenkontext `app.current_org`

- Die Policies prüfen `org_id` gegen `current_setting('app.current_org')`. Ohne Kontext liefert jede Abfrage keine Zeilen.
- Den Kontext setzt `withOrg(db, orgId, work)` aus `backend/src/db.ts` per `set_config(..., true)` nur für eine Transaktion, damit keine Verbindung aus dem Pool ihn weiterträgt.
- `organisation`: Policy `id = app.current_org`, nur `SELECT` für die Anwendung. RLS ist aktiv, aber ohne `FORCE`, damit die Eigentümerin Organisationen anlegen kann.
- Nichts wird physisch gelöscht (R-5.5): Benutzer werden über `aktiv` deaktiviert.
- Fremdschlüsselprüfungen umgehen RLS. Verweise zwischen fachlichen Tabellen sind deshalb zusammengesetzt, `(org_id, x_id)` auf `(org_id, id)`. Ein Test prüft das im Datenbankkatalog für alle Tabellen, auch künftige.

### Isolationstest (R-4.3)

```bash
npm run test:isolation -w backend
```

`backend/src/isolation.db.test.ts` braucht eine migrierte Datenbank (Schritt 4 oben) und legt eigene Testorganisationen an. Mit der Sitzung von Organisation A greift der Test je Route auf Daten von B zu. Danach prüft er: keine Werte von B in der Antwort, Bestand von B unverändert, Positivkontrolle gelingt. Er läuft auch in `npm test` und in der CI.

- Erwartet wird 404 oder 403. Abweichungen: Einlösen liefert 400, damit die Antwort nicht verrät, dass es den Token in einer anderen Organisation gibt. Ein Cookie mit Benutzer und Organisation aus verschiedenen Mandanten liefert 401. `GET /api/sitzung` und `POST /api/einladungen` adressieren keinen Datensatz und ignorieren fremde IDs.
- Fremde IDs im Pfad (`/api/berichte/:id`) ergeben 404. Fremde IDs im Body (Projekt, Mitarbeiter, Gerät, Zeile) ergeben 400 mit derselben Antwort wie eine unbekannte ID; unter `entfernt` treffen sie nichts.
- Grenze: Es gibt keine Route zum Löschen. Löschen fremder Zeilen prüfen `mandant.db.test.ts` und `bericht.db.test.ts` auf Datenbankebene.

### Neue Route eintragen

Ein Sicherungsnetz im selben Test liest alle registrierten Fastify-Routen aus und schlägt fehl, wenn eine nicht eingetragen ist.

1. Route innerhalb von `buildApp()` registrieren, geschützte Routen im Bereich mit `requireSession`. Außerhalb sieht das Sicherungsnetz sie nicht.
2. In `isolationsfaelle` einen Eintrag `'METHODE /pfad'` anlegen: `angriff` (Sitzung A, Daten von B, erwartet 404 oder 403) und `kontrolle` (derselbe Aufruf gelingt der berechtigten Organisation). Andere Statuscodes am Fall begründen.
3. Nur wenn die Route keine Daten einer Organisation berührt: in `ohneMandantenbezug` mit Begründung eintragen.
4. Zu jeder `GET`-Route legt Fastify eine `HEAD`-Route an; auch sie braucht einen Eintrag.
5. Neue fachliche Tabellen in `bestand()` ergänzen, damit Änderungen an B auffallen, und neue Kennungen in `erwarteKeineDatenVonB()`.

## Tagesbericht: Rollen und Status

Tabellen nach `docs/Anforderung.md`, Abschnitt 5 (Migrationen 0007 bis 0009). Die Regeln gelten in der Datenbank, unabhängig von der Anwendung (R-3.1):

| Bereich                                            | Mitarbeiter                            | Bauleitung                                                 |
| -------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------- |
| `auftraggeber`, `projekt`, `mitarbeiter`, `geraet` | lesen                                  | lesen, anlegen, ändern                                     |
| `tagesbericht` und Zeilen (`bericht_*`)            | nur eigene lesen, anlegen, ändern      | alle der Organisation lesen, nur eigene anlegen und ändern |
| `audit_eintrag`                                    | eigene lesen, im eigenen Namen anfügen | alle lesen, im eigenen Namen anfügen                       |

- Der Benutzer kommt aus `app.current_benutzer` (`withOrg(..., benutzerId)`). Ohne aktiven Benutzer der Organisation gibt es keine Berichte zu sehen und nichts zu schreiben.
- Status (R-5.1): nur `entwurf` → `freigegeben`. Danach sind Bericht und Zeilen eingefroren, auch gegen neue Zeilen. Verstöße melden SQLSTATE `TB001`. `storniert` existiert als Wert, aber ohne Übergang (F-11).
- Zeilen im Entwurf werden über `entfernt_am` als entfernt markiert. Anzeige und Auswertungen lesen die Sichten `bericht_*_aktiv`.
- Kein `DELETE` für die Anwendung. `id`, `org_id`, `tagesbericht_id`, `erfasst_von`, `erstellt_am` und `freigegeben_am` kann sie nicht ändern, `audit_eintrag` nur lesen und anfügen.
- IDs sind UUIDv7 und dürfen vom Client kommen; andere Versionen lehnt die Datenbank ab.

Weitere Grenzen (Einzelheiten zu den bekannten Grenzen oben):

- Keine Zuordnung von Mitarbeitern zu Projekten (zurückgestellt): Mitarbeiter sehen alle Projekte ihrer Organisation, nicht nur zugewiesene.
- Keine Verknüpfung von `mitarbeiter` (Stammdaten) mit `benutzer` (Konto) (zurückgestellt): „Eigener Bericht“ heißt, der angemeldete Benutzer hat ihn erfasst (`erfasst_von`).
- `audit_eintrag` schreiben die Routen in derselben Transaktion wie die Änderung (NF-10). Direktes SQL an der API vorbei hinterlässt keinen Eintrag.
- `benutzer` hat keine Rollen-Policy. Wer als `tagesbericht_app` beliebiges SQL ausführen kann, könnte dort seine Rolle ändern oder `app.current_benutzer` selbst setzen. Die Rollenregeln schützen vor Fehlern in Abfragen der Anwendung, nicht vor beliebigem SQL.
- Direkte Abfragen der Basistabellen zeigen auch entfernte Zeilen. Die API liest über die Sichten `bericht_*_aktiv`.
- Die Datenbank sperrt archivierte Projekte und deaktivierte Mitarbeiter oder Geräte nicht, das prüft nur die API. Wird etwas in genau dem Moment archiviert, in dem gespeichert wird, kann die Verwendung noch durchgehen: Mitarbeiter dürfen Stammdaten nicht sperren (RLS).
- Ein älterer Entwurf mit inzwischen archiviertem Projekt oder deaktivierter Person lässt sich nicht freigeben, auch wenn die Stunden vorher geleistet wurden. Reaktivieren geht nur in der Datenbank, denn die Pflege der Stammdaten in der Oberfläche ist zurückgestellt (F-04).
- Der letzte Stand gewinnt: Bearbeiten zwei Geräte denselben Entwurf, überschreibt das spätere Speichern Kopf und gemeinsame Zeilen. Auch ein verspätet ankommender alter Aufruf kann das. Entfernte Zeilen kommen dabei nicht zurück.
- Die Übersicht zeigt keine Gesamtzahl, sondern lädt seitenweise nach. Nach dem Öffnen eines Berichts bleiben die Filter erhalten, die Liste beginnt aber wieder oben.
- Demo-Berichte (`npm run seed:berichte`) tragen als `freigegeben_am` und im Audit den Zeitpunkt des Skriptlaufs, nicht das Berichtsdatum: Beides setzt die Datenbank. Stornierte gibt es nicht, weil der Übergang fehlt (F-11).
- Nicht gespeicherte Eingaben überstehen Fehler beim Senden, aber kein Neuladen der Seite (davor warnt der Browser). Offline-Erfassung ist AP-G.
- Ein Bericht ohne Zeilen darf freigegeben werden.
- IDs sind global eindeutig: Gibt ein Client eine ID vor, die eine andere Organisation schon nutzt, entsteht ein Schlüsselkonflikt. Er verrät nur, dass es die ID gibt; eine zufällige UUIDv7 ist praktisch nicht zu erraten.
- `hash_self` und `hash_prev` kommen mit AP-E, `bericht_embedding` mit AP-D.

### Routen

| Route                             | Zweck                                                                      |
| --------------------------------- | -------------------------------------------------------------------------- |
| `GET /api/auswahl`                | nicht archivierte Projekte, aktive Mitarbeiter und Geräte                  |
| `GET /api/behinderungen`          | Behinderungsübersicht: Zeilen und Summen je Art                            |
| `GET /api/berichte`               | Übersicht mit Filtern, seitenweise                                         |
| `GET /api/berichtsfilter`         | Projekte und Mitarbeiter für die Filter, auch archivierte und deaktivierte |
| `GET /api/berichte/:id`           | Bericht mit allen nicht entfernten Zeilen                                  |
| `PUT /api/berichte/:id`           | anlegen (201) oder Entwurf ändern (200), die ID vergibt der Client         |
| `POST /api/berichte/:id/freigabe` | freigeben, nur durch den Erfasser                                          |

- 404: Bericht für diesen Benutzer nicht sichtbar, gleicher Text wie bei einer unbekannten ID. 403: Die Bauleitung ändert einen fremden Entwurf. 409: Der Bericht ist kein Entwurf mehr, auch bei ungültigem Body. 400: Eingaben, mit `felder` für alle Meldungen.
- Idempotent: Wiederholtes Senden derselben Eingabe ändert nichts und schreibt kein weiteres Audit. Zeilen entfernt nur die Liste `entfernt`, Weglassen nicht.
- Archivierte Projekte und deaktivierte Mitarbeiter oder Geräte: neue Verwendungen lehnt das Speichern ab (400). Unveränderte Verweise eines älteren Entwurfs bleiben speicherbar und sind in der Oberfläche gekennzeichnet; die Freigabe lehnt sie ab und nennt die Zeile.

### Übersicht (F-09)

- Filter, alle freiwillig und kombinierbar: `projektId`, `von`, `bis`, `mitarbeiterId`, `status`. „Mitarbeiter“ meint eine Person in einer nicht entfernten Stundenzeile, nicht den Erfasser.
- Neueste zuerst, 25 je Seite, weiter mit `nach=<datum>_<id>` aus `weiter`. Ein neuer Bericht verschiebt dadurch keine Seite.
- Wer welche Berichte sieht, entscheidet allein die RLS. Fremde oder unbekannte IDs im Filter ergeben eine leere Liste.
- Indizes: Migration 0010. `bericht-liste.perf.db.test.ts` prüft jede Filterkombination unter 500 ms bei 5.000 Berichten, mit veralteter und mit frischer Tabellenstatistik. Der Test läuft nach allen anderen.

### Behinderungsübersicht (F-16)

- Seite „Behinderungen“ (`#behinderungen`): Filter nach Baustelle, Zeitraum und Art, darunter Gesamtsummen, ein Balkendiagramm der Ausfallstunden je Art, Summen je Art und die einzelnen Behinderungen. Jede Zeile führt zu ihrem Bericht.
- Es zählen nur freigegebene Berichte; Entwürfe, stornierte Berichte und entfernte Zeilen nicht. Personenstunden sind Dauer × Personen; Personen selbst werden nicht über Zeilen summiert.
- Zeilen und Summen kommen aus einer einzigen SQL-Anweisung über dieselbe Menge. Die Datenbank rechnet, nicht die Oberfläche.
- Sichtbarkeit wie bei den Berichten über RLS. Mitarbeiter sehen nur eigene Berichte; die Seite weist darauf hin, dass ihre Summen nur diese enthalten.
- Grenzen: keine Seiten, bei sehr großen Zeiträumen wird die Antwort entsprechend lang. Das Diagramm zeigt nur Ausfallstunden, Personenstunden stehen in der Tabelle. Kein Export und kein PDF. Stornierte Berichte gibt es noch nicht (F-11), die Bedingung ist aber schon wirksam und getestet. Die Darstellung bei 360 px ist nur über den Aufbau abgesichert (Balken skalieren mit der Breite, Zeilen gestapelt), nicht im Browser gemessen.

## Anmeldung und Sitzung

- `POST /api/anmeldung` (`{ email, passwort }`), `POST /api/abmeldung`, `GET /api/sitzung` (Name, E-Mail, Rolle, Organisation).
- Passwörter als Argon2id-Hash (`argon2`, NF-9). Die E-Mail ist global eindeutig, ohne Unterschied zwischen Groß- und Kleinschreibung.
- Vor dem Login ist die Organisation unbekannt. Deshalb sucht die Anwendung den Benutzer nur über `anmeldung_benutzer(email)`. Diese Funktion läuft mit SECURITY DEFINER als `tagesbericht_anmeldung` und liefert höchstens eine Zeile (ID, Organisation, Hash, aktiv). Die RLS von `tagesbericht_app` bleibt unverändert.
- Unbekannte E-Mail, falsches Passwort und deaktivierter Benutzer liefern dieselbe Antwort (401). Auch bei unbekannter E-Mail läuft eine Argon2-Prüfung.
- Sitzung: verschlüsseltes Cookie `sitzung` (`@fastify/secure-session`) mit `benutzerId` und `orgId`; `HttpOnly`, `SameSite=Strict`, Pfad `/api`, 8 Stunden; `Secure` außer bei `NODE_ENV=development` (`npm run dev`).
- Jede geschützte Route bekommt nur `request.mandant.run(...)`. Das ist `withOrg()` mit der `orgId` der Sitzung, ein Zugriff ohne Mandantenkontext ist nicht vorgesehen. Bei jeder Anfrage wird geprüft, ob der Benutzer noch aktiv ist.
- Grenze: Die Sitzung liegt nur im Cookie. Abmelden löscht das Cookie im Browser, eine vorher kopierte Kopie bleibt aber bis zum Ablauf (höchstens 8 Stunden) gültig. Sofort ungültig wird sie nur, wenn der Benutzer deaktiviert wird.
- Nicht gebaut: Begrenzung von Login-Versuchen, Passwort ändern.

## Einladungen und Rollen

- `POST /api/einladungen` (`{ email, rolle }`): nur Bauleitung, sonst 403. Die Antwort enthält den Token genau einmal; in der Datenbank steht nur sein SHA-256-Hash. Gültig 7 Tage, einmal einlösbar.
- `POST /api/einladungen/einloesen` (`{ token, name, passwort }`, Name Pflicht mit höchstens 200 Zeichen, Passwort mindestens 12 Zeichen): ohne Sitzung. Legt den Benutzer mit E-Mail, Rolle und Organisation der Einladung an. Danach normal anmelden.
- Kein E-Mail-Versand: Die Bauleitung kopiert den Link `/#einladung=<token>` und gibt ihn selbst weiter. Das Fragment geht nicht an den Server und steht in keinem Log.
- Unbekannter, abgelaufener oder eingelöster Token, Sitzung einer anderen Organisation und bereits vergebene E-Mail liefern dieselbe Antwort (400, „Einladung ist nicht gültig“).
- Die Rolle wird bei jeder Anfrage frisch aus der Datenbank gelesen. Zusätzlich erzwingt die Policy `einladung_nur_bauleitung` (Migration 0006) die Regel über `app.current_benutzer` (R-3.1). Für `benutzer` gibt es noch keine Rollen-Policy, dort trennt die Datenbank nur nach Organisation.
- Beim Einlösen ist die Organisation noch unbekannt. `einladung_organisation(token_hash)` liefert deshalb nur die `org_id` zu einem exakten Hash, alles Weitere läuft über `withOrg()`.
- Grenze: Wer einlädt, kennt auch den Link. Eine Bauleitung könnte ihn selbst einlösen und aus dem Scheitern eines frischen Tokens schließen, dass es die E-Mail schon gibt, oder ein Konto unter einer fremden E-Mail anlegen. Ohne E-Mail-Versand und mit global eindeutiger E-Mail lässt sich das nicht verhindern.
- Nicht gebaut: Einladungen auflisten oder widerrufen, Begrenzung von Einlöseversuchen.

## Fehlerantworten

Unerwartete Fehler beantwortet jede Route mit 500 und „Fehler im Server“, ohne Einzelheiten. Ins Protokoll gehen bei Datenbankfehlern SQL-Text und Fehlercode, aber keine Parameter und Zeileninhalte (Passwort-Hashes, Berichtsinhalte).

## Oberfläche (F-17)

- Gemeinsame Gestaltung in `frontend/src/stil.ts` (Farben, Abstände, Bausteine) und `frontend/src/basis.css` (Schrift, Umbruch langer Wörter, sichtbarer Tastaturfokus). Alle Text- und Hintergrundfarben erreichen Kontrast AA; `stil.test.ts` rechnet das nach.
- Berichtsliste: je Eintrag Datum mit Wochentag, Status als Wort, Baustelle, Erfasser, Stundensumme und Zahl der Behinderungen. Bei 0 Treffern ein Satz, was zu tun ist.
- Berichtsansicht: jeder Wert beschriftet, leere Abschnitte „Nichts erfasst“, ein Hinweis, warum ein Bericht nur zu lesen ist.
- Erfassung: nummerierte Abschnitte (Baustelle und Datum, Wetter, Stunden, Geräte, Material, Vorkommnisse und Bemerkung, Behinderungen), Pflichtfelder mit `*`, kurze Hilfen. Meldungen des Backends stehen direkt am Feld (verknüpft über `aria-describedby`) und verschwinden, sobald das Feld geändert wird; darunter eine Zusammenfassung. Eingaben bleiben bei jedem Fehler erhalten.
- Störungen erscheinen als ein verständlicher Satz (keine Verbindung, Server nicht erreichbar, Anmeldung abgelaufen, keine Berechtigung, Fehler im Server). Wo Eingaben offen sind, sagt der Satz, dass sie noch da sind.
- `schmal.test.tsx` prüft für alle Seiten, was bei 360 px seitliches Scrollen auslösen könnte: feste Breiten, einzeilige Darstellung, Felder ohne volle Breite, nicht skalierende Grafiken, breite Tabellen.
- `bedienbarkeit.test.tsx` (NF-4) prüft für alle Seiten: Bedienelemente mindestens 48 × 48 px, nur Farben aus `stil.ts`, jedes Feld beschriftet, Klicks nur auf Links und Knöpfen, sichtbarer Fokus. Beim Wechsel der Ansicht springt der Fokus auf die Überschrift, bei der Freigabe-Rückfrage auf die Frage.

### Tastatur

Hauptwege ohne Maus: Mit Tab durch Navigation, Liste und Formular, Enter öffnet Links und betätigt Knöpfe, Leertaste wählt die Art einer Behinderung. Nach dem Öffnen eines Berichts oder dem Wechsel der Seite steht der Fokus auf der Überschrift; Tab führt von dort weiter.

### Sichtprüfung bei 360 px

Der Test ersetzt keinen Blick in den Browser. So prüfen:

1. `npm run dev`, Seite im Browser öffnen, Entwicklerwerkzeuge (F12), Gerätesymbol („Device Toolbar“), Breite 360, Höhe 740.
2. Anmelden, dann nacheinander öffnen: Berichte (mit und ohne Filter), einen Bericht mit Behinderung, „Neuer Bericht“, Behinderungen.
3. Auf jeder Seite ganz nach unten scrollen. Erfüllt ist es, wenn sich die Seite nicht seitlich verschieben lässt und kein Text am rechten Rand abgeschnitten ist.

## Qualitätssicherung

- `npm run lint` (ESLint und Prettier), `npm test` (Vitest). Die Datenbanktests (`backend/src/*.db.test.ts`) brauchen eine migrierte Datenbank und laufen gegen die echte PostgreSQL.
- Pre-Commit-Hook: prüft vor jedem Commit die gestagten Änderungen mit gitleaks auf Zugangsdaten und führt Lint aus. Er wird durch `scripts/setup-dev.sh` aktiviert (`git config core.hooksPath .githooks`). Der Hook wird nicht umgangen.
- GitHub Actions (`.github/workflows/ci.yml`): bei Push auf `main` und bei Pull Requests Lint, Einrichtung der Rollen, Migration gegen PostgreSQL mit pgvector, Mandanten-Isolationstest je Route, Tests und gitleaks über die gesamte Historie.
- Dependabot meldet wöchentlich Updates für npm und GitHub Actions.

## Secrets

- Konfiguration und Zugangsdaten nur über Umgebungsvariablen. Vorlage: `.env.example`. Die Datei `.env` ist von Git ausgeschlossen und wird nie eingecheckt.
- In Codespaces Zugangsdaten als Codespaces-Secrets hinterlegen (Repository-Einstellungen, „Secrets and variables“, „Codespaces“).
