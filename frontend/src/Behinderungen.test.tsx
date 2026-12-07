import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import {
  AuswertungsFilterFelder,
  Behinderungen,
  Diagramm,
  Ergebnis,
} from './Behinderungen';
import { Navigation } from './Bericht';
import {
  achse,
  auswertungUrl,
  leererAuswertungsFilter,
  stundenJeArt,
  zielAusHash,
  type Auswertung,
} from './bericht-logik';

const auswertung: Auswertung = {
  zeilen: [
    {
      id: 'z1',
      berichtId: 'b1',
      berichtsdatum: '2026-10-15',
      projekt: { nummer: 'P-2', name: 'Baustelle Zwei', archiviert: true },
      art: 'sonstiges',
      ausfallstunden: 6.25,
      betroffenePersonen: 8,
      personenstunden: 50,
      beschreibung: 'Kampfmittelverdacht',
    },
  ],
  summen: {
    jeArt: [
      { art: 'wetter', anzahl: 3, ausfallstunden: 7, personenstunden: 15.5 },
      {
        art: 'sonstiges',
        anzahl: 1,
        ausfallstunden: 6.25,
        personenstunden: 50,
      },
    ],
    gesamt: { anzahl: 4, ausfallstunden: 13.25, personenstunden: 65.5 },
  },
  nurEigene: false,
};

const text = (html: string) =>
  html
    .replace(/<!-- -->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

describe('Achse', () => {
  it.each([
    [0, 1, 1],
    [0.4, 0.4, 0.1],
    [0.3, 0.3, 0.1],
    [24, 25, 5],
    [7, 8, 2],
    [13.25, 15, 5],
    [96, 100, 20],
    [101, 150, 50],
  ])('Höchstwert %s: bis %s in Schritten von %s', (max, bis, schritt) => {
    expect(achse(max)).toEqual({ bis, schritt });
    expect(bis / schritt).toBeLessThanOrEqual(5);
  });
});

describe('Diagramm', () => {
  const html = renderToString(<Diagramm jeArt={auswertung.summen.jeArt} />);

  it('zeigt alle fünf Arten, fehlende mit 0, Werte an den Balken', () => {
    expect(stundenJeArt(auswertung.summen.jeArt).map((w) => w.stunden)).toEqual(
      [7, 0, 0, 0, 6.25],
    );
    const t = text(html);
    for (const teil of [
      'Wetter 7 h',
      'Leitungsfund 0 h',
      'Lieferung 0 h',
      'Genehmigung 0 h',
      'Sonstiges 6,25 h',
    ]) {
      expect(t).toContain(teil);
    }
  });

  it('beschriftet beide Achsen und ist ohne Farbe lesbar', () => {
    const t = text(html);
    expect(t).toContain('Art');
    expect(t).toContain('Ausfallstunden (h)');
    // Teilstriche 0 bis 8 in Zweierschritten.
    for (const strich of ['0', '2', '4', '6', '8']) {
      expect(html).toContain(`>${strich}</text>`);
    }
    // Eine einzige Balkenfarbe: Nichts hängt an Farbunterschieden.
    expect(new Set(html.match(/fill="[^"]+"/g))).toEqual(
      new Set(['fill="#1a4f8b"']),
    );
    expect(html).toContain('role="img"');
    expect(html).toContain(
      'aria-label="Ausfallstunden je Art: Wetter 7 Stunden, Leitungsfund 0 Stunden',
    );
  });

  it('skaliert mit der Breite statt fester Pixel', () => {
    expect(html).toMatch(/viewBox="0 0 340 \d+"/);
    expect(html).toContain('width="100%"');
  });
});

describe('Ergebnis', () => {
  it('zeigt Summen, Summen je Art und Zeilen mit Link zum Bericht', () => {
    const html = renderToString(<Ergebnis auswertung={auswertung} />);
    const t = text(html);
    for (const teil of [
      'Behinderungen: 4',
      'Ausfallstunden: 13,25 h',
      'Personenstunden (Dauer × Personen): 65,5 h',
      'Wetter 3 7 15,5',
      'Do., 15.10.2026 · Sonstiges',
      'Baustelle: P-2 Baustelle Zwei (archiviert)',
      'Dauer: 6,25 h × 8 Personen = 50 Personenstunden',
      'Beschreibung: Kampfmittelverdacht',
    ]) {
      expect(t).toContain(teil);
    }
    expect(html).toContain('href="#bericht=b1"');
    // Personen werden nicht summiert.
    expect(t).not.toMatch(/Personen gesamt|Summe Personen/);
  });

  it('sagt bei leerem Ergebnis, dass es nichts gibt, statt ein Diagramm zu zeigen', () => {
    const html = renderToString(
      <Ergebnis
        auswertung={{
          zeilen: [],
          summen: {
            jeArt: [],
            gesamt: { anzahl: 0, ausfallstunden: 0, personenstunden: 0 },
          },
          nurEigene: false,
        }}
      />,
    );
    expect(text(html)).toContain(
      'Für diese Auswahl gibt es keine Behinderungen in freigegebenen Berichten.',
    );
    expect(html).not.toContain('<svg');
  });

  it('vermeidet Werbebegriffe', () => {
    const html =
      renderToString(<Ergebnis auswertung={auswertung} />) +
      renderToString(
        <Behinderungen filter={leererAuswertungsFilter} onFilter={() => {}} />,
      );
    expect(html).not.toMatch(/rechtssicher|gerichtsfest|manipulationssicher/i);
    expect(text(html)).toContain('Behinderungsübersicht');
  });
});

describe('Filter und Navigation', () => {
  it('sendet nur gesetzte Filter', () => {
    expect(auswertungUrl(leererAuswertungsFilter)).toBe('/api/behinderungen');
    expect(
      auswertungUrl({
        ...leererAuswertungsFilter,
        projektId: 'p',
        art: 'wetter',
      }),
    ).toBe('/api/behinderungen?projektId=p&art=wetter');
  });

  it('erkennt die Adresse der Übersicht', () => {
    expect(zielAusHash('#behinderungen')).toEqual({ art: 'auswertung' });
  });

  it('die aktive Seite ist kein Link', () => {
    const html = renderToString(
      <Navigation aktiv="auswertung" onAbmelden={() => {}} />,
    );
    expect(html).toContain('href="#"');
    expect(html).not.toContain('href="#behinderungen"');
    expect(html).toContain('aria-current="page"');
  });

  // NF-4.
  it('alle Bedienelemente sind mindestens 48 × 48 px', () => {
    const html =
      renderToString(
        <AuswertungsFilterFelder
          filter={leererAuswertungsFilter}
          werte={{
            projekte: [{ id: 'p', nummer: 'P', name: 'X', archiviert: false }],
            mitarbeiter: [],
          }}
          onFilter={() => {}}
        />,
      ) +
      renderToString(<Ergebnis auswertung={auswertung} />) +
      renderToString(<Navigation aktiv="berichte" onAbmelden={() => {}} />);
    const elemente = html.match(/<(a|button|input|select)\b[^>]*>/g) ?? [];
    expect(elemente.length).toBeGreaterThan(6);
    for (const e of elemente) {
      expect(e).toContain('min-height:48px');
      expect(e).toMatch(/min-width:48px|width:100%/);
    }
  });
});
