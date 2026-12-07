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
  type Formular,
} from './bericht-logik';

const auswahl: Auswahl = {
  projekte: [{ id: 'p1', nummer: 'M-1', name: 'Haus A' }],
  mitarbeiter: [{ id: 'm1', name: 'Mira Albrecht' }],
  geraete: [{ id: 'g1', kennung: 'K', bezeichnung: 'Turmdrehkran' }],
};

const formular = (f: Formular) =>
  renderToString(
    <BerichtFormular formular={f} auswahl={auswahl} onChange={() => {}} />,
  );

function voll(): Formular {
  let f = mitStunde(leeresFormular(), auswahl.mitarbeiter[0]!);
  f = mitGeraet(f, auswahl.geraete[0]!);
  return mitBehinderung(mitMaterial(f));
}

describe('Formular', () => {
  it('zeigt alle Angaben und das heutige Datum', () => {
    const html = formular(leeresFormular());
    for (const text of [
      'Projekt (Pflichtfeld)',
      'Haus A',
      'Datum (Pflichtfeld)',
      `value="${leeresFormular().berichtsdatum}"`,
      'Wetter',
      'Temperatur in °C',
      'Mira Albrecht',
      'Turmdrehkran',
      'Material hinzufügen',
      'Bemerkung',
      'Vorkommnisse',
      'Behinderung hinzufügen',
    ]) {
      expect(html).toContain(text);
    }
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

  it('zeigt den freigegebenen Bericht ohne Eingabefelder', () => {
    const bericht: Bericht = {
      id: 'x',
      status: 'freigegeben',
      eigener: true,
      erfasstVon: 'Jonas Kerber',
      freigegebenAm: '2026-11-30T15:00:00.000Z',
      projektId: 'p1',
      projekt: { nummer: 'M-1', name: 'Haus A', waehlbar: true },
      berichtsdatum: '2026-11-30',
      wetterText: null,
      temperaturC: 0,
      bemerkung: null,
      vorkommnisse: null,
      stunden: [],
      geraete: [],
      material: [],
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
    const html = renderToString(<BerichtLesen bericht={bericht} />);
    for (const text of ['30.11.2026', 'Leitungsfund', '1,5', 'freigegeben']) {
      expect(html).toContain(text);
    }
    expect(html).not.toMatch(/<(input|select|textarea|button)/);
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
