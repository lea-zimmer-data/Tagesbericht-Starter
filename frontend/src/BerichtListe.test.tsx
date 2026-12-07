import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { BerichtBereich } from './Bericht';
import { Eintraege, FilterFelder, LeereListe } from './BerichtListe';
import { leererFilter, type ListenEintrag } from './bericht-logik';

const eintrag: ListenEintrag = {
  id: 'abc',
  berichtsdatum: '2026-10-05',
  status: 'entwurf',
  erfasstVon: 'Jonas Kerber',
  eigener: false,
  projekt: { nummer: 'M-1', name: 'Haus A', archiviert: true },
  stundenSumme: 16.5,
  behinderungen: 2,
};

const filter = (f = leererFilter) =>
  renderToString(
    <FilterFelder
      filter={f}
      werte={{
        projekte: [
          { id: 'p', nummer: 'M-1', name: 'Haus A', archiviert: true },
        ],
        mitarbeiter: [{ id: 'm', name: 'Rosa Tannhoff', aktiv: false }],
      }}
      onFilter={() => {}}
    />,
  );

const text = (html: string) =>
  html
    .replace(/<!-- -->/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ');

describe('Einträge', () => {
  it('zeigen Datum, Status, Baustelle, Erfasser, Stunden und Behinderungen', () => {
    const html = renderToString(<Eintraege berichte={[eintrag]} />);
    expect(html).toContain('href="#bericht=abc"');
    for (const teil of [
      'Mo., 05.10.2026',
      'Entwurf',
      'Baustelle: M-1 Haus A (archiviert)',
      'Erfasst von: Jonas Kerber',
      'Stunden: 16,5 h',
      'Behinderungen: 2 Behinderungen',
    ]) {
      expect(text(html)).toContain(teil);
    }
    const eigener = text(
      renderToString(
        <Eintraege
          berichte={[
            {
              ...eintrag,
              eigener: true,
              status: 'freigegeben',
              behinderungen: 0,
              stundenSumme: 0,
            },
          ]}
        />,
      ),
    );
    for (const teil of [
      'Freigegeben',
      'Erfasst von: Ihnen',
      'Stunden: 0 h',
      'Behinderungen: keine',
    ]) {
      expect(eigener).toContain(teil);
    }
  });

  it('erklären bei 0 Treffern, was zu tun ist', () => {
    expect(text(renderToString(<LeereListe gefiltert />))).toContain(
      'Keine Berichte passen zu diesen Filtern. Ändern Sie die Filter oder setzen Sie sie zurück.',
    );
    expect(text(renderToString(<LeereListe gefiltert={false} />))).toContain(
      'Noch keine Berichte. Über „Neuer Bericht“ legen Sie den ersten an.',
    );
  });
});

describe('Filter', () => {
  it('bietet auch Archiviertes und Deaktiviertes an', () => {
    const t = text(filter());
    for (const teil of [
      'M-1 Haus A (archiviert)',
      'Rosa Tannhoff (deaktiviert)',
      'Von',
      'Bis',
      'Entwurf',
      'Freigegeben',
      'Storniert',
    ]) {
      expect(t).toContain(teil);
    }
  });

  it('zeigt die Zahl aktiver Filter', () => {
    expect(text(filter())).not.toContain('aktiv)');
    expect(
      text(filter({ ...leererFilter, status: 'entwurf', von: '2026-10-01' })),
    ).toContain('Filter (2 aktiv)');
  });
});

// NF-4.
it('alle Bedienelemente sind mindestens 48 × 48 px', () => {
  const html =
    filter() +
    renderToString(<Eintraege berichte={[eintrag]} />) +
    renderToString(
      <BerichtBereich onUngespeichert={() => {}} onAbmelden={() => {}} />,
    );
  const elemente =
    html.match(/<(a|button|input|select|summary)\b[^>]*>/g) ?? [];
  expect(elemente.length).toBeGreaterThan(10);
  for (const e of elemente) {
    expect(e).toContain('min-height:48px');
    expect(e).toMatch(/min-width:48px|width:100%/);
  }
});
