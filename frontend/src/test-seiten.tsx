// Nur für Tests: alle Seiten der Oberfläche als HTML, für die Prüfungen auf
// schmale Bildschirme (schmal.test.tsx) und Bedienbarkeit (bedienbarkeit.test.tsx).
import { renderToString } from 'react-dom/server';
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

export const LANG =
  'Regenrückhaltebeckenzulaufsanierungsabschnittsbeschreibung';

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

const erfassung = mitBehinderung(
  mitMaterial(
    mitGeraet(mitStunde(leeresFormular(), { id: 'm', name: LANG }), {
      id: 'g',
      bezeichnung: LANG,
    }),
  ),
);
const erfassungsAuswahl = {
  projekte: [{ id: 'p', nummer: 'L-2504', name: LANG }],
  mitarbeiter: [{ id: 'm', name: 'Lena Hofstetter' }],
  geraete: [{ id: 'g', kennung: 'K', bezeichnung: 'Kettenbagger 22 t' }],
};

/** Alle Seiten, gerendert mit langen Texten und vollen Formularen. */
export const seiten: Record<string, string> = {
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
      formular={erfassung}
      auswahl={erfassungsAuswahl}
      onChange={nichts}
    />,
  ),
  // Mit Fehlermeldungen an Feldern, an der ganzen Zeile und an der Art.
  'Erfassung mit Fehlern': renderToString(
    <BerichtFormular
      formular={erfassung}
      auswahl={erfassungsAuswahl}
      onChange={nichts}
      fehler={{
        projektId: 'Projekt auswählen',
        [`${erfassung.stunden[0]!.id}.stunden`]: `Stundenzeile 1: ${LANG}`,
        [erfassung.geraete[0]!.id]: 'Gerätezeile 1: Gerät ist nicht wählbar',
        [`${erfassung.behinderungen[0]!.id}.art`]:
          'Behinderung 1: Art der Behinderung auswählen',
      }}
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
