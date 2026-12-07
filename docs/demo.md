# Demo in 5 Minuten

Der Ablauf zeigt, was der digitale Tagesbericht kann: Ein Mitarbeiter erfasst einen Bericht mit Behinderung und gibt ihn frei, danach lässt er sich nicht mehr ändern. Die Bauleitung findet ihn in Liste und Behinderungsübersicht wieder. Eine zweite Firma sieht nichts davon. Alle Namen und Daten sind erfunden.

## Vorbereitung (vor der Vorführung)

1. Anwendung nach README starten, Demo-Daten anlegen:
   ```bash
   npm run seed
   npm run seed:berichte
   npm run dev
   ```
2. Die Passwörter der Demo-Konten gibt `npm run seed` auf der Konsole aus. Für ein festes Passwort vorher `DEMO_PASSWORT` in `.env` setzen (mindestens 12 Zeichen). Passwörter stehen nie in diesem Dokument.
3. Browser öffnen (im Codespace: Reiter „Ports“, Port 5173, Weltkugel-Symbol). Für die Ansicht wie auf dem Smartphone: F12, Gerätesymbol, Breite 360.

Benötigte Konten (Passwort aus `npm run seed`):

| Rolle | Firma | E-Mail |
|---|---|---|
| Mitarbeiter | Hochbau Morgenrot GmbH | jonas.kerber@morgenrot.example |
| Bauleitung | Hochbau Morgenrot GmbH | henrike.sommerfeld@morgenrot.example |
| Bauleitung | Tiefbau Lindenfeld KG | konrad.wiesner@lindenfeld.example |

## Ablauf

### 1. Bericht mit Behinderung erfassen (Minute 0 bis 2)

Als **Mitarbeiter** (Jonas Kerber) anmelden.

1. „Neuer Bericht“ antippen. Das Datum steht auf heute.
2. Baustelle „M-2601 Wohnanlage Seeblick, Haus A“ wählen, Wetter „Regen“.
3. Unter „3. Stunden“ „+ Jonas Kerber“ antippen, Tätigkeit „Schalung“, Stunden „8“. Dann „+ Mira Albrecht“ antippen: Tätigkeit und Stunden werden übernommen.
4. Unter „7. Behinderungen“ „Behinderung hinzufügen“, Art „Wetter“, Dauer „2“, Personen „2“, Beschreibung „Starkregen, Baugrube voll Wasser“.
5. „Entwurf speichern“. Die Adresse zeigt jetzt `#bericht=…`.

Das zeigt: Erfassung auf dem Smartphone, Werte werden übernommen, Behinderungen werden strukturiert erfasst.

### 2. Freigeben, danach scheitert jede Änderung (Minute 2 bis 2:30)

1. Die Adresse kopieren und in einem **zweiten Tab** öffnen. Dort steht derselbe Entwurf.
2. Im ersten Tab „Freigeben“ und „Ja, freigeben“. Es erscheint „✓ Bericht freigegeben“, darüber „Der Bericht ist nicht mehr änderbar“.
3. Im zweiten Tab die Bemerkung ändern und „Entwurf speichern“. Die Anwendung lehnt ab: „Der Bericht ist freigegeben und kann nicht mehr geändert werden“. Die Eingaben bleiben stehen; „Freigegebenen Bericht ansehen“ zeigt den gültigen Stand.
4. Die Adresse des Berichts für Schritt 4 merken (kopieren), dann „Abmelden“.

Das zeigt: Ein freigegebener Bericht ist eingefroren. Die Datenbank selbst verhindert jede Änderung, nicht nur die Oberfläche.

### 3. Bauleitung: Liste, Behinderungsübersicht, zurück zum Bericht (Minute 2:30 bis 4)

Als **Bauleitung** von Hochbau Morgenrot (Henrike Sommerfeld) anmelden.

1. In der Berichtsliste den neuen Bericht oben sehen: Datum, Baustelle, Erfasser, Stundensumme, „1 Behinderung“.
2. „Filter“ aufklappen, Baustelle „M-2601“ wählen, dann Status „Entwurf“: Die Liste zeigt nur noch offene Entwürfe dieser Baustelle. Mit „Filter zurücksetzen“ wieder alles.
3. „Behinderungen“ öffnen, Baustelle „M-2601“ wählen. Oben die Summen, darunter das Diagramm der Ausfallstunden je Art, dann jede einzelne Behinderung.
4. Die Behinderung „Starkregen, Baugrube voll Wasser“ antippen: Es öffnet sich der Originalbericht.

Das zeigt: Die Bauleitung sieht alle Berichte ihrer Firma, die Datenbank rechnet die Summen, jede Zahl führt zum Bericht zurück.

### 4. Zweite Firma sieht nichts davon (Minute 4 bis 5)

„Abmelden“, dann als **Bauleitung** von Tiefbau Lindenfeld (Konrad Wiesner) anmelden.

1. Die Berichtsliste zeigt nur Baustellen von Lindenfeld (L-…), nicht den neuen Bericht.
2. Die gemerkte Adresse aus Schritt 2 einfügen und öffnen: „Dieser Bericht wurde nicht gefunden.“

Das zeigt: Die Firmen sind in der Datenbank getrennt. Auch wer die Adresse eines fremden Berichts kennt, bekommt ihn nicht zu sehen.

## Wenn etwas nicht klappt

- **„Blocked request. This host … is not allowed“:** Den Stand von `main` holen (`git pull`), dann `npm run dev` neu starten.
- **Anmeldung schlägt fehl:** `npm run seed` erneut ausführen; jeder Lauf setzt neue Passwörter, außer `DEMO_PASSWORT` ist gesetzt.
- **„Der Server ist gerade nicht erreichbar“:** Das Terminal mit `npm run dev` prüfen und den Befehl neu starten.
- Jeder Durchlauf legt einen weiteren freigegebenen Bericht an. Er lässt sich über die Anwendung nicht löschen; das ist so gewollt.
