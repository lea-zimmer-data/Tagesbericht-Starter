import { describe, expect, it } from 'vitest';
import { berichtBody, eingabeFehler, MAX_ZEILEN } from './bericht-eingabe.js';

const ID = (n: number) =>
  `019a0000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const stunde = (werte = {}) => ({
  id: ID(1),
  mitarbeiterId: ID(90),
  taetigkeit: 'Schalung',
  stunden: 8,
  ...werte,
});
const behinderung = (werte = {}) => ({
  id: ID(4),
  art: 'wetter',
  ausfallstunden: 1.5,
  betroffenePersonen: 3,
  beschreibung: 'Starkregen',
  ...werte,
});
const material = (werte = {}) => ({
  id: ID(3),
  bezeichnung: 'Beton',
  menge: 3.5,
  einheit: 'm3',
  ...werte,
});
const kopf = (werte = {}) => ({
  projektId: ID(91),
  berichtsdatum: '2026-11-30',
  ...werte,
});

function meldungen(body: unknown) {
  const r = berichtBody.safeParse(body);
  return r.success ? [] : eingabeFehler(r.error).map((f) => f.meldung);
}

describe('Kopf', () => {
  it('braucht nur Projekt und Datum, ergänzt den Rest', () => {
    expect(berichtBody.parse(kopf({ bemerkung: '  ' }))).toEqual({
      ...kopf(),
      wetterText: null,
      temperaturC: null,
      bemerkung: null,
      vorkommnisse: null,
      stunden: [],
      geraete: [],
      material: [],
      behinderungen: [],
      entfernt: [],
    });
  });

  it('meldet fehlende Pflichtfelder auf Deutsch', () => {
    expect(meldungen({})).toEqual(['Projekt auswählen', 'Datum angeben']);
    expect(meldungen(null)).toEqual(['Bericht angeben']);
  });

  it.each(['2026-02-30', '30.11.2026', '0001-01-01', ''])(
    'lehnt Datum %j ab',
    (berichtsdatum) => {
      expect(meldungen(kopf({ berichtsdatum }))).toContain('Datum angeben');
    },
  );

  it('prüft Temperatur und Texte', () => {
    expect(meldungen(kopf({ temperaturC: -12.5 }))).toEqual([]);
    for (const temperaturC of [61, -61, 'warm', 3.25]) {
      expect(meldungen(kopf({ temperaturC }))).toHaveLength(1);
    }
    for (const bemerkung of ['a\0b', 'a\ud800b']) {
      expect(meldungen(kopf({ bemerkung }))).toEqual([
        'Bemerkung: ungültiges Zeichen',
      ]);
    }
    expect(meldungen(kopf({ bemerkung: 'Emoji 😀' }))).toEqual([]);
    expect(meldungen(kopf({ bemerkung: 'x'.repeat(5001) }))).toHaveLength(1);
  });

  it('ignoriert Felder, die der Client nicht bestimmen darf', () => {
    const b = berichtBody.parse(
      kopf({ orgId: ID(5), erfasstVon: ID(6), status: 'freigegeben' }),
    );
    for (const feld of ['orgId', 'erfasstVon', 'status']) {
      expect(b).not.toHaveProperty(feld);
    }
  });
});

describe('Zeilen', () => {
  it.each([0.01, 0.25, 8, 24])('erlaubt %s Stunden', (n) => {
    expect(meldungen(kopf({ stunden: [stunde({ stunden: n })] }))).toEqual([]);
    expect(
      meldungen(kopf({ behinderungen: [behinderung({ ausfallstunden: n })] })),
    ).toEqual([]);
  });

  it.each([0, -1, 24.01])('lehnt %s Stunden ab', (n) => {
    const bereich = 'müssen größer als 0 und höchstens 24 sein';
    expect(
      meldungen(
        kopf({ stunden: [stunde(), stunde({ id: ID(2), stunden: n })] }),
      ),
    ).toEqual([`Stundenzeile 2: Stunden ${bereich}`]);
    expect(
      meldungen(
        kopf({ geraete: [{ id: ID(2), geraetId: ID(92), stunden: n }] }),
      ),
    ).toEqual([`Gerätezeile 1: Stunden ${bereich}`]);
    expect(
      meldungen(kopf({ behinderungen: [behinderung({ ausfallstunden: n })] })),
    ).toEqual([`Behinderung 1: Ausfallstunden ${bereich}`]);
  });

  it.each([0.001, 1.005, 1e-10, 23.999])(
    'lehnt %s Stunden statt zu runden ab',
    (n) => {
      expect(meldungen(kopf({ stunden: [stunde({ stunden: n })] }))).toEqual([
        'Stundenzeile 1: Stunden: höchstens 2 Nachkommastellen',
      ]);
    },
  );

  it.each([null, undefined, '8', 'acht'])('lehnt Stunden %j ab', (n) => {
    expect(meldungen(kopf({ stunden: [stunde({ stunden: n })] }))).toEqual([
      'Stundenzeile 1: Stunden als Zahl angeben',
    ]);
  });

  it.each([0, -1, 1.5, null, undefined, '3'])(
    'lehnt betroffene Personen %j ab',
    (n) => {
      expect(
        meldungen(
          kopf({ behinderungen: [behinderung({ betroffenePersonen: n })] }),
        ),
      ).toEqual([
        'Behinderung 1: Betroffene Personen: ganze Zahl ab 1 angeben',
      ]);
    },
  );

  it('prüft Art und Beschreibung der Behinderung', () => {
    expect(
      meldungen(
        kopf({
          behinderungen: [behinderung({ art: 'streik', beschreibung: ' ' })],
        }),
      ),
    ).toEqual([
      'Behinderung 1: Art der Behinderung auswählen',
      'Behinderung 1: Beschreibung angeben',
    ]);
  });

  it('erlaubt Menge 0, lehnt negative Mengen ab', () => {
    expect(meldungen(kopf({ material: [material({ menge: 0 })] }))).toEqual([]);
    expect(meldungen(kopf({ material: [material({ menge: -0.5 })] }))).toEqual([
      'Materialzeile 1: Menge darf nicht negativ sein',
    ]);
  });

  it('verlangt die übrigen Angaben', () => {
    expect(
      meldungen(
        kopf({
          stunden: [{ id: ID(1), stunden: 8 }],
          geraete: [{ id: ID(2), stunden: 8 }],
          material: [{ id: ID(3), menge: 1 }],
        }),
      ),
    ).toEqual([
      'Stundenzeile 1: Mitarbeiter auswählen',
      'Stundenzeile 1: Tätigkeit angeben',
      'Gerätezeile 1: Gerät auswählen',
      'Materialzeile 1: Bezeichnung angeben',
      'Materialzeile 1: Einheit angeben',
    ]);
  });

  it('lehnt doppelte und zugleich entfernte Zeilen-IDs ab', () => {
    expect(
      meldungen(
        kopf({ stunden: [stunde()], material: [material({ id: ID(1) })] }),
      ),
    ).toEqual(['Materialzeile 1: Zeile ist doppelt']);
    expect(meldungen(kopf({ stunden: [stunde()], entfernt: [ID(1)] }))).toEqual(
      ['Stundenzeile 1: Zeile ist doppelt'],
    );
  });

  it('verlangt UUIDv7 und vereinheitlicht die Schreibweise', () => {
    expect(
      meldungen(
        kopf({
          stunden: [stunde({ id: '3f0c8d0e-6c1b-4f0a-9d55-0b8f6a1c2d3e' })],
        }),
      ),
    ).toEqual(['Stundenzeile 1: ID ist keine gültige UUIDv7']);
    const gross = '019A0000-0000-7000-8000-00000000ABCD';
    const b = berichtBody.parse(kopf({ stunden: [stunde({ id: gross })] }));
    expect(b.stunden[0]!.id).toBe(gross.toLowerCase());
  });

  it('begrenzt die Zeilenzahl', () => {
    const viele = Array.from({ length: MAX_ZEILEN + 1 }, (_, i) =>
      stunde({ id: ID(i) }),
    );
    expect(meldungen(kopf({ stunden: viele }))).toEqual([
      `Höchstens ${MAX_ZEILEN} Zeilen`,
    ]);
  });
});
