import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { Inhalt } from './App';
import {
  BerichtBereich,
  BerichtFormular,
  BerichtLesen,
  FreigabeFrage,
} from './Bericht';
import {
  leeresFormular,
  mitBehinderung,
  mitGeraet,
  mitMaterial,
  mitStunde,
  type Auswahl,
  type Bericht,
  type FeldfehlerJeFeld,
  type Formular,
} from './bericht-logik';

const auswahl: Auswahl = {
  projekte: [{ id: 'p1', nummer: 'M-1', name: 'Haus A' }],
  mitarbeiter: [{ id: 'm1', name: 'Mira Albrecht' }],
  geraete: [{ id: 'g1', kennung: 'K', bezeichnung: 'Turmdrehkran' }],
};

const formular = (f: Formular, fehler?: FeldfehlerJeFeld) =>
  renderToString(
    <BerichtFormular
      formular={f}
      auswahl={auswahl}
      onChange={() => {}}
      fehler={fehler}
    />,
  );

function voll(): Formular {
  let f = mitStunde(leeresFormular(), auswahl.mitarbeiter[0]!);
  f = mitGeraet(f, auswahl.geraete[0]!);
  return mitBehinderung(mitMaterial(f));
}

const nurText = (html: string) =>
  html
    .replace(/<!-- -->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

describe('Formular', () => {
  it('zeigt alle Angaben in fester Reihenfolge und das heutige Datum', () => {
    const html = formular(voll());
    const t = nurText(html);
    const reihenfolge = [
      'Felder mit * sind Pflicht.',
      '1. Baustelle und Datum',
      'Baustelle *',
      'Datum *',
      '2. Wetter',
      'Temperatur in °C',
      '3. Stunden',
      'Stundenzeile 1 · Mira Albrecht',
      'Tätigkeit *',
      'Stunden *',
      'Zuschlag',
      '4. Geräte',
      'Gerät 1 · Turmdrehkran',
      'Einsatz in Stunden *',
      '5. Material',
      'Bezeichnung *',
      'Menge *',
      'Einheit *',
      '6. Vorkommnisse und Bemerkung',
      'Vorkommnisse',
      'Bemerkung',
      '7. Behinderungen',
      'Art *',
      'Dauer der Unterbrechung in Stunden *',
      'Anzahl betroffener Personen *',
      'Kurze Beschreibung *',
      'Behinderung hinzufügen',
    ];
    let ab = 0;
    for (const teil of reihenfolge) {
      const stelle = t.indexOf(teil, ab);
      expect(stelle, teil).toBeGreaterThanOrEqual(0);
      ab = stelle + teil.length;
    }
    expect(html).toContain(`value="${leeresFormular().berichtsdatum}"`);
  });

  it('jedes Feld hat eine Beschriftung, Pflichtfelder sind ausgezeichnet', () => {
    const html = formular(voll());
    const felder = html.match(/<(input|select|textarea)\b[^>]*>/g) ?? [];
    expect(felder.length).toBeGreaterThan(10);
    for (const f of felder) {
      const id = f.match(/\bid="([^"]+)"/)?.[1];
      expect(id, f).toBeDefined();
      expect(html).toContain(`<label for="${id}">`);
    }
    // Baustelle, Datum, 2 Stunden-, 1 Geräte-, 3 Material-, 3 Behinderungsfelder.
    expect(html.match(/aria-required="true"/g)).toHaveLength(11);
  });

  it('zeigt Fehler am Feld, markiert es und nennt Fehler der ganzen Zeile', () => {
    const f = voll();
    const stunde = f.stunden[0]!.id;
    const html = formular(
      {
        ...f,
      },
      {
        projektId: 'Projekt auswählen',
        [`${stunde}.taetigkeit`]: 'Stundenzeile 1: Tätigkeit angeben',
        [stunde]: 'Stundenzeile 1: Mitarbeiter ist nicht wählbar',
        [`${f.behinderungen[0]!.id}.art`]:
          'Behinderung 1: Art der Behinderung auswählen',
      },
    );
    const t = nurText(html);
    for (const meldung of [
      'Projekt auswählen',
      'Stundenzeile 1: Tätigkeit angeben',
      'Stundenzeile 1: Mitarbeiter ist nicht wählbar',
      'Behinderung 1: Art der Behinderung auswählen',
    ]) {
      expect(t).toContain(meldung);
    }
    // Feld und Meldung sind verknüpft, das Feld ist als ungültig markiert.
    const ungueltig =
      html.match(/<(input|select)\b[^>]*aria-invalid="true"[^>]*>/g) ?? [];
    expect(ungueltig).toHaveLength(2);
    for (const feld of ungueltig) {
      const ids = feld.match(/aria-describedby="([^"]+)"/)![1]!.split(' ');
      const fehlerId = ids.find((i) => i.endsWith('-fehler'))!;
      expect(html).toMatch(new RegExp(`id="${fehlerId}" role="alert"`));
    }
    // Die Meldung zur Tätigkeit steht direkt unter diesem Feld.
    expect(t.indexOf('Tätigkeit angeben')).toBeLessThan(t.indexOf('Stunden *'));
  });

  it('zeigt die Behinderung nur bei Bedarf, die Art zum Antippen', () => {
    expect(formular(leeresFormular())).not.toContain('Dauer der Unterbrechung');
    const html = formular(mitBehinderung(leeresFormular()));
    for (const text of [
      'Wetter',
      'Leitungsfund',
      'Lieferung',
      'Genehmigung',
      'Sonstiges',
      'Dauer der Unterbrechung in Stunden',
      'Anzahl betroffener Personen',
      'Kurze Beschreibung',
    ]) {
      expect(html).toContain(text);
    }
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(5);
  });

  it('kennzeichnet nicht mehr wählbare Verweise', () => {
    const f = voll();
    const html = formular({
      ...f,
      projektId: 'alt',
      altesProjekt: { id: 'alt', name: 'M-0 Alt' },
      stunden: [{ ...f.stunden[0]!, waehlbar: false }],
    });
    expect(html.match(/nicht mehr wählbar/g)).toHaveLength(2);
  });

  // NF-4. Die Größe steht am Element selbst, ohne Stylesheet.
  it('alle Bedienelemente sind mindestens 48 × 48 px', () => {
    const html =
      formular(voll()) +
      renderToString(
        <BerichtBereich onUngespeichert={() => {}} onAbmelden={() => {}} />,
      ) +
      renderToString(<FreigabeFrage onJa={() => {}} onNein={() => {}} />);
    const elemente =
      html.match(/<(button|input|select|textarea)\b[^>]*>/g) ?? [];
    expect(elemente.length).toBeGreaterThan(20);
    for (const e of elemente) {
      expect(e).toContain('min-height:48px');
      expect(e).toMatch(/min-width:48px|width:100%/);
    }
  });
});

describe('Rückfrage und Leseansicht', () => {
  it('nennt die Folge der Freigabe', () => {
    const html = renderToString(
      <FreigabeFrage onJa={() => {}} onNein={() => {}} />,
    );
    expect(html).toContain('niemand mehr ändern');
    expect(html).toContain('Abbrechen');
  });

  const gelesen: Bericht = {
    id: 'x',
    status: 'freigegeben',
    eigener: true,
    erfasstVon: 'Jonas Kerber',
    freigegebenAm: '2026-11-30T15:00:00.000Z',
    projektId: 'p1',
    projekt: { nummer: 'M-1', name: 'Haus A', waehlbar: false },
    berichtsdatum: '2026-11-30',
    wetterText: null,
    temperaturC: 0,
    bemerkung: null,
    vorkommnisse: null,
    stunden: [
      {
        id: 's1',
        mitarbeiterId: 'm',
        mitarbeiterName: 'Mira Albrecht',
        waehlbar: true,
        taetigkeit: 'Schalung',
        stunden: 7.5,
        zuschlagArt: null,
      },
      {
        id: 's2',
        mitarbeiterId: 'm2',
        mitarbeiterName: 'Rosa Tannhoff',
        waehlbar: false,
        taetigkeit: 'Bewehrung',
        stunden: 1.25,
        zuschlagArt: 'Überstunden',
      },
    ],
    geraete: [],
    material: [{ id: 'a', bezeichnung: 'Beton', menge: 3.5, einheit: 'm3' }],
    behinderungen: [
      {
        id: 'b',
        art: 'leitungsfund',
        ausfallstunden: 1.5,
        betroffenePersonen: 4,
        beschreibung: 'Kabel',
      },
    ],
  };
  const lesen = (b: Bericht) =>
    renderToString(<BerichtLesen bericht={b} />)
      .replace(/<!-- -->/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');

  it('beschriftet jeden Wert und nennt leere Abschnitte', () => {
    const t = lesen(gelesen);
    for (const teil of [
      'Datum: Mo., 30.11.2026',
      'Baustelle: M-1 Haus A (archiviert)',
      'Erfasst von: Ihnen',
      'Status: Freigegeben',
      'Wetter: nicht angegeben',
      'Temperatur: 0 °C',
      'Summe: 8,75 h',
      'Mitarbeiter: Mira Albrecht',
      'Tätigkeit: Schalung',
      'Stunden: 7,5 h',
      'Zuschlag: keiner',
      'Mitarbeiter: Rosa Tannhoff (nicht mehr aktiv)',
      'Zuschlag: Überstunden',
      'Geräte Nichts erfasst',
      'Bezeichnung: Beton',
      'Menge: 3,5',
      'Einheit: m3',
      'Bemerkung Nichts erfasst',
      'Vorkommnisse Nichts erfasst',
      'Art: Leitungsfund',
      'Dauer der Unterbrechung: 1,5 h',
      'Betroffene Personen: 4',
      'Beschreibung: Kabel',
    ]) {
      expect(t).toContain(teil);
    }
    expect(t).not.toContain('–');
  });

  it('sagt, warum der Bericht nur zu lesen ist', () => {
    expect(lesen(gelesen)).toMatch(
      /Freigegeben am 30\.11\.2026, \d\d:00 Uhr\. Der Bericht ist nicht mehr änderbar\./,
    );
    expect(
      lesen({
        ...gelesen,
        status: 'entwurf',
        eigener: false,
        freigegebenAm: null,
      }),
    ).toContain(
      'Entwurf von Jonas Kerber. Nur Jonas Kerber kann ihn bearbeiten und freigeben.',
    );
  });

  it('enthält keine Eingabefelder', () => {
    expect(renderToString(<BerichtLesen bericht={gelesen} />)).not.toMatch(
      /<(input|select|textarea|button)/,
    );
  });

  it('beide Rollen können erfassen', () => {
    for (const rolle of ['mitarbeiter', 'bauleitung'] as const) {
      const profil = {
        name: 'Name',
        email: 'a@b.example',
        rolle,
        organisation: { name: 'Org' },
      };
      const html = renderToString(
        <Inhalt
          profil={profil}
          token={null}
          onLogin={() => {}}
          onLogout={() => {}}
          onEingeloest={() => {}}
        />,
      );
      expect(html).toContain('Neuer Bericht');
    }
  });
});
