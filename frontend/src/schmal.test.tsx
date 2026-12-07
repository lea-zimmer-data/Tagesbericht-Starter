// F-17: Bei 360 px Breite nichts abgeschnitten, kein seitliches Scrollen.
// Ohne Browser im Test: geprüft wird, was eine Seite breiter als 360 px machen
// könnte. Die Sichtprüfung steht im README (Klickanleitung).
import { readFileSync } from 'node:fs';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Inhalt, LoginForm } from './App';
import { AuswertungsFilterFelder, Ergebnis } from './Behinderungen';
import { BerichtFormular, BerichtLesen } from './Bericht';
import { Eintraege, FilterFelder, LeereListe } from './BerichtListe';
import { EinladungLink, EinloesenForm } from './Einladung';
import {
  leererAuswertungsFilter,
  leererFilter,
  leeresFormular,
  mitBehinderung,
  mitGeraet,
  mitMaterial,
  mitStunde,
  type Auswertung,
  type Bericht,
} from './bericht-logik';

// 360 px abzüglich 16 px Seitenrand links und rechts.
const NUTZBAR = 328;
const LANG = 'Regenrückhaltebeckenzulaufsanierungsabschnittsbeschreibung';

const werte = {
  projekte: [{ id: 'p', nummer: 'L-2504', name: LANG, archiviert: true }],
  mitarbeiter: [{ id: 'm', name: 'Rosa Tannhoff', aktiv: false }],
};
const profil = {
  name: 'Henrike Sommerfeld',
  email: 'h@morgenrot.example',
  rolle: 'bauleitung' as const,
  organisation: { name: 'Hochbau Morgenrot GmbH' },
};
const bericht: Bericht = {
  id: 'x',
  status: 'entwurf',
  eigener: false,
  erfasstVon: 'Jonas Kerber',
  freigegebenAm: null,
  projektId: 'p',
  projekt: { nummer: 'L-2504', name: LANG, waehlbar: false },
  berichtsdatum: '2026-09-23',
  wetterText: 'Nebel am Morgen',
  temperaturC: 14.5,
  bemerkung: LANG,
  vorkommnisse: null,
  stunden: [
    {
      id: 's',
      mitarbeiterId: 'm',
      mitarbeiterName: 'Lena Hofstetter',
      waehlbar: true,
      taetigkeit: LANG,
      stunden: 8,
      zuschlagArt: 'Überstunden',
    },
  ],
  geraete: [],
  material: [{ id: 'a', bezeichnung: LANG, menge: 494, einheit: 'm2' }],
  behinderungen: [
    {
      id: 'b',
      art: 'leitungsfund',
      ausfallstunden: 3,
      betroffenePersonen: 6,
      beschreibung: LANG,
    },
  ],
};
const auswertung: Auswertung = {
  zeilen: [
    {
      id: 'z',
      berichtId: 'x',
      berichtsdatum: '2026-09-23',
      projekt: { nummer: 'L-2504', name: LANG, archiviert: true },
      art: 'leitungsfund',
      ausfallstunden: 3,
      betroffenePersonen: 6,
      personenstunden: 18,
      beschreibung: LANG,
    },
  ],
  summen: {
    jeArt: [
      {
        art: 'genehmigung',
        anzahl: 2,
        ausfallstunden: 9.5,
        personenstunden: 73.5,
      },
    ],
    gesamt: { anzahl: 2, ausfallstunden: 9.5, personenstunden: 73.5 },
  },
  nurEigene: true,
};
const nichts = () => {};

const seiten: Record<string, string> = {
  Anmeldung: renderToString(<LoginForm onLogin={nichts} />),
  'Einladung einlösen': renderToString(
    <EinloesenForm token="t" onEingeloest={nichts} />,
  ),
  'Startseite Bauleitung': renderToString(
    <Inhalt
      profil={profil}
      token={null}
      onLogin={nichts}
      onLogout={nichts}
      onEingeloest={nichts}
    />,
  ),
  Einladungslink: renderToString(
    <EinladungLink
      origin="https://demo.example"
      einladung={{
        email: 'neu@morgenrot.example',
        rolle: 'mitarbeiter',
        gueltigBis: '2026-12-14T10:00:00Z',
        token: 'x'.repeat(43),
      }}
    />,
  ),
  Berichtsliste: renderToString(
    <>
      <FilterFelder filter={leererFilter} werte={werte} onFilter={nichts} />
      <Eintraege
        berichte={[
          {
            id: 'x',
            berichtsdatum: '2026-09-23',
            status: 'freigegeben',
            erfasstVon: 'Lena Hofstetter',
            eigener: false,
            projekt: { nummer: 'L-2504', name: LANG, archiviert: true },
            stundenSumme: 17,
            behinderungen: 1,
          },
        ]}
      />
      <LeereListe gefiltert />
    </>,
  ),
  Berichtsansicht: renderToString(<BerichtLesen bericht={bericht} />),
  Erfassung: renderToString(
    <BerichtFormular
      formular={mitBehinderung(
        mitMaterial(
          mitGeraet(mitStunde(leeresFormular(), { id: 'm', name: LANG }), {
            id: 'g',
            bezeichnung: LANG,
          }),
        ),
      )}
      auswahl={{
        projekte: [{ id: 'p', nummer: 'L-2504', name: LANG }],
        mitarbeiter: [{ id: 'm', name: 'Lena Hofstetter' }],
        geraete: [{ id: 'g', kennung: 'K', bezeichnung: 'Kettenbagger 22 t' }],
      }}
      onChange={nichts}
    />,
  ),
  Behinderungsübersicht: renderToString(
    <>
      <AuswertungsFilterFelder
        filter={leererAuswertungsFilter}
        werte={werte}
        onFilter={nichts}
      />
      <Ergebnis auswertung={auswertung} />
    </>,
  ),
};

describe.each(Object.entries(seiten))('%s bei 360 px', (_, html) => {
  it('hat keine feste Breite über die nutzbare Breite', () => {
    // max-width begrenzt nur und zählt deshalb nicht.
    const breiten = [
      ...html.matchAll(/(?<![-\w])(?:min-)?width:\s*(\d+(?:\.\d+)?)px/g),
    ].map((m) => Number(m[1]));
    expect(breiten.filter((b) => b > NUTZBAR)).toEqual([]);
    expect(html).not.toMatch(/<(img|iframe|pre)\b/);
  });

  it('erzwingt keine einzeilige Darstellung', () => {
    expect(html).not.toMatch(/white-space:\s*nowrap/);
  });

  it('Eingabefelder passen sich der Breite an', () => {
    for (const f of html.match(/<(input|select|textarea)\b[^>]*>/g) ?? []) {
      expect(f, f).toMatch(/(?<![-\w])width:100%|max-width:100%/);
    }
  });

  it('Grafiken skalieren mit der Breite', () => {
    for (const svg of html.match(/<svg\b[^>]*>/g) ?? []) {
      expect(svg).toContain('width="100%"');
    }
  });

  it('Tabellen haben höchstens vier Spalten', () => {
    for (const zeile of html.match(/<tr\b.*?<\/tr>/g) ?? []) {
      expect((zeile.match(/<t[hd]\b/g) ?? []).length).toBeLessThanOrEqual(4);
    }
  });
});

it('lange Wörter brechen um (basis.css)', () => {
  const css = readFileSync(new URL('./basis.css', import.meta.url), 'utf8');
  expect(css).toMatch(/overflow-wrap:\s*anywhere/);
  expect(css).toMatch(/box-sizing:\s*border-box/);
});
