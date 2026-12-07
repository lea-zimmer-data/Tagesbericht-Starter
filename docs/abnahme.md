# Abnahme gegen die Anforderung

Stand: 07.12.2026, Anforderung Version 1.3 (`docs/Anforderung.md`, Abschnitt 7). Geprüft sind die Muss-Anforderungen, die für die Demo gebaut wurden. Belege sind automatische Tests (laufen in `npm test` und in der CI gegen eine echte PostgreSQL) oder Klickschritte, die Lea selbst durchgeführt hat.

| Anforderung | Abnahmekriterium | Beleg | Ergebnis |
|---|---|---|---|
| **F-01** Organisation und Anmeldung | Zwei Demo-Organisationen mit je einer Bauleitung und mehreren Mitarbeitern per Befehl erzeugbar | `npm run seed`: „Demo-Daten angelegt: 2 Organisationen, 8 Benutzer“ (je 1 Bauleitung, 3 Mitarbeiter), nachgespielt auf einer frischen Datenbank. Anmeldung mit Argon2id: `auth.db.test.ts` › „meldet mit richtigem Passwort an und setzt ein sicheres Cookie“ | erfüllt |
| **F-02** Nutzer einladen | Zweites Einlösen schlägt fehl, ebenso ein abgelaufenes; Eingeladener in derselben `org_id` | `einladung.db.test.ts` › „schlägt beim zweiten Mal fehl und ändert nichts“, „antwortet bei eingelöst, abgelaufen und unbekannt gleich“, „gelingt einmal: Benutzer in derselben org_id …“, „lehnt Mitarbeiter ab (403)“ | erfüllt |
| **F-05** Tagesbericht erfassen | Bericht mit 5 Stundenzeilen in unter 90 Sekunden | Stoppuhr, Lea: 78 Sekunden (nach AP-C), 79 Sekunden (nach AP-H Block 2, Smartphone-Ansicht 360 px) | erfüllt |
| | Nach der Freigabe liefert jeder Änderungsversuch über die API HTTP 409 | `bericht-api.db.test.ts` › „nach der Freigabe liefert jeder Änderungsversuch 409“, „gleichzeitiges Ändern und Freigeben umgeht die Regel nicht“; Klickschritt `docs/demo.md`, Schritt 2 (zweiter Tab) | erfüllt |
| | Formular mit Projekt, Datum, Wetter, Stunden-, Geräte-, Materialzeilen, Bemerkung, Vorkommnisse; Freigabe durch den Erfasser | `Bericht.test.tsx` › „zeigt alle Angaben in fester Reihenfolge …“; `bericht-api.db.test.ts` › „die Bauleitung gibt eigene Berichte frei, fremde nicht (403)“ | erfüllt |
| **F-09** Berichtsübersicht und Filter | Filterkombination liefert bei 5.000 Berichten Ergebnisse in unter 500 ms | `bericht-liste.perf.db.test.ts`: 72 Kombinationen, je als Bauleitung und Mitarbeiter, mit veralteter und frischer Statistik; langsamster Aufruf zuletzt 30 ms. Richtigkeit der Filter: `bericht-liste.db.test.ts` › „jede Kombination liefert genau die erwarteten Berichte in Reihenfolge“ | erfüllt |
| **F-16** Behinderungsnachweis | Summen stimmen mit einem nachgerechneten Testbestand überein | `behinderung-auswertung.db.test.ts` › „Summen gegen den nachgerechneten Bestand“ (10 Filterfälle, Erwartungen von Hand gerechnet; Grenztage, Entwurf, entfernte Zeile, storniert); auf Demo-Daten mit unabhängiger SQL-Abfrage verglichen (L-2504, September 2026: 6 Behinderungen, 23 h, 102 Personenstunden) | erfüllt |
| | Jede Zeile führt zum Originalbericht | `behinderung-auswertung.db.test.ts` › „zeigen alle Angaben, sortiert nach Datum, und führen zum Bericht“; Klickschritt `docs/demo.md`, Schritt 3.4 | erfüllt |
| | Keine Daten fremder Organisationen | `behinderung-auswertung.db.test.ts` › „enthalten nichts aus anderen Organisationen“; Isolationstest `GET /api/behinderungen` | erfüllt |
| | Einfaches Diagramm der Ausfallstunden je Art | `Behinderungen.test.tsx` › „Diagramm“ (alle Arten, Werte an den Balken, beschriftete Achsen, eine Farbe) | erfüllt |
| **F-17** Verständliche Oberfläche | Bei 360 px nichts abgeschnitten, kein seitliches Scrollen | `schmal.test.tsx` (9 Seiten); Sichtprüfung im Browser durch Lea (Klicktests AP-H Block 1 und 2) | erfüllt |
| | Listeneinträge mit Datum, Projekt, Erfasser, Stundensumme, Behinderungen | `BerichtListe.test.tsx` › „zeigen Datum, Status, Baustelle, Erfasser, Stunden und Behinderungen“ | erfüllt |
| | Alle Werte beschriftet, leere Abschnitte sagen „Nichts erfasst“ | `Bericht.test.tsx` › „beschriftet jeden Wert und nennt leere Abschnitte“ | erfüllt |
| | NF-4 geprüft (48 × 48 px, Kontrast AA) | `bedienbarkeit.test.tsx`, `stil.test.ts` (alle Farbpaare ≥ 4,5 : 1) | erfüllt |
| | Eine fachfremde Person erfasst ohne Erklärung einen Bericht und findet ihn wieder | Test mit einer fachfremden Person steht aus | **offen** |
| | **F-17 gesamt** | | **teilweise** |

## Ablauf der Demo

Der Ablauf aus `docs/demo.md` lief am 07.12.2026 als Skript über HTTP auf einer frischen Datenbank durch, eingerichtet nur nach den Schritten im README (frischer Klon, `setup-dev.sh`, Rollen, Migration, `npm run seed`, `npm run seed:berichte`, `npm run dev`): alle Schritte bestanden, einschließlich der Codespace-Adresse ohne Zusatzeinstellung. Ein Durchlauf im Browser steht noch aus.

## Nicht Teil dieser Abnahme

F-03, F-11, F-12 und die Hash-Kette sind laut Anforderung 1.3 zurückgestellt, F-15 (KI-Suche) folgt mit AP-D. Siehe README, „Bekannte Grenzen“.
