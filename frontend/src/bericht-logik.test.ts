import { describe, expect, it, vi } from 'vitest';
import {
  alsBody,
  ausBericht,
  berichtHash,
  berichtIdAusHash,
  feldfehlerZuordnen,
  heute,
  ladeAuswahl,
  ladeListe,
  leererFilter,
  leeresFormular,
  listenUrl,
  mitAenderung,
  mitBehinderung,
  mitGeraet,
  mitMaterial,
  mitStunde,
  NEU_HASH,
  nurNeueste,
  ohneBehobene,
  ohneZeile,
  speichere,
  speichereUndGibFrei,
  uuidv7,
  zahl,
  zielAusHash,
  type Bericht,
} from './bericht-logik';

const bericht: Bericht = {
  id: '019a0000-0000-7000-8000-000000000001',
  status: 'entwurf',
  eigener: true,
  erfasstVon: 'Jonas Kerber',
  freigegebenAm: null,
  projektId: 'p1',
  projekt: { nummer: 'M-1', name: 'Haus A', waehlbar: true },
  berichtsdatum: '2026-11-30',
  wetterText: 'Regen',
  temperaturC: -2.5,
  bemerkung: null,
  vorkommnisse: 'Besuch',
  stunden: [
    {
      id: 's1',
      mitarbeiterId: 'm1',
      mitarbeiterName: 'Mira',
      waehlbar: false,
      taetigkeit: 'Schalung',
      stunden: 7.5,
      zuschlagArt: null,
    },
  ],
  geraete: [
    { id: 'g1', geraetId: 'x', geraetName: 'Kran', waehlbar: true, stunden: 2 },
  ],
  material: [{ id: 'a1', bezeichnung: 'Beton', menge: 3.5, einheit: 'm3' }],
  behinderungen: [
    {
      id: 'b1',
      art: 'wetter',
      ausfallstunden: 1.5,
      betroffenePersonen: 4,
      beschreibung: 'Starkregen',
    },
  ],
};

/** Antworten der Reihe nach; eine Error-Instanz wird geworfen. */
function folge(...antworten: ([number, unknown] | Error)[]) {
  const rest = [...antworten];
  return vi.fn(async () => {
    const a = rest.shift();
    if (!a) throw new Error('zu viele Aufrufe');
    if (a instanceof Error) throw a;
    return { ok: a[0] < 300, status: a[0], json: async () => a[1] };
  }) as unknown as typeof fetch;
}

const aufrufe = (fetchFn: typeof fetch) =>
  vi
    .mocked(fetchFn)
    .mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);

describe('uuidv7', () => {
  it('ist Version 7, trägt die Zeit und ist eindeutig', () => {
    const v7 =
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const ids = Array.from({ length: 500 }, () => uuidv7());
    for (const id of ids) expect(id).toMatch(v7);
    expect(new Set(ids).size).toBe(500);
    // Beispiel aus RFC 9562, Anhang A.6.
    expect(uuidv7(0x017f22e279b0).slice(0, 15)).toBe('017f22e2-79b0-7');
  });
});

describe('Eingaben', () => {
  it('liest Zahlen mit Komma und Punkt, lässt Unlesbares stehen', () => {
    expect(zahl('7,5')).toBe(7.5);
    expect(zahl(' 7.5 ')).toBe(7.5);
    expect(zahl('-3')).toBe(-3);
    expect(zahl(' ')).toBeNull();
    for (const t of ['acht', '1,2,3', '7h', '1e3', '0x10']) {
      expect(zahl(t)).toBe(t);
    }
  });

  it('nimmt das Datum in Ortszeit', () => {
    expect(heute(new Date(2026, 10, 30, 0, 30))).toBe('2026-11-30');
    expect(leeresFormular().berichtsdatum).toBe(heute());
  });

  it('übernimmt Werte der letzten Zeile, die erste ist leer', () => {
    let f = mitStunde(leeresFormular(), { id: 'm1', name: 'Mira' });
    expect(f.stunden[0]).toMatchObject({ taetigkeit: '', stunden: '' });
    f = mitAenderung(f, 'stunden', f.stunden[0]!.id, {
      taetigkeit: 'Schalung',
      stunden: '8',
    });
    for (let i = 0; i < 4; i++) f = mitStunde(f, { id: 'm2', name: 'Emil' });
    expect(f.stunden).toHaveLength(5);
    for (const z of f.stunden) {
      expect(z).toMatchObject({ taetigkeit: 'Schalung', stunden: '8' });
    }
    expect(new Set(f.stunden.map((z) => z.id)).size).toBe(5);
  });

  it('meldet entfernte Zeilen ausdrücklich', () => {
    let f = mitMaterial(
      mitGeraet(leeresFormular(), { id: 'g', bezeichnung: 'Kran' }),
    );
    const id = f.material[0]!.id;
    f = ohneZeile(f, 'material', id);
    expect(f.material).toEqual([]);
    expect(alsBody(f).entfernt).toEqual([id]);
    expect(f.geraete).toHaveLength(1);
  });

  it('beginnt ohne Behinderung', () => {
    expect(leeresFormular().behinderungen).toEqual([]);
    expect(mitBehinderung(leeresFormular()).behinderungen).toHaveLength(1);
  });

  it('wandelt den Bericht ins Formular und zurück', () => {
    const f = ausBericht(bericht);
    expect(f.temperaturC).toBe('-2,5');
    expect(f.stunden[0]).toMatchObject({ stunden: '7,5', waehlbar: false });
    const body = alsBody(f);
    expect(body).toMatchObject({
      projektId: 'p1',
      temperaturC: -2.5,
      stunden: [{ id: 's1', mitarbeiterId: 'm1', stunden: 7.5 }],
      geraete: [{ id: 'g1', geraetId: 'x', stunden: 2 }],
      material: bericht.material,
      behinderungen: bericht.behinderungen,
      entfernt: [],
    });
  });

  it('behält ein archiviertes Projekt sichtbar', () => {
    const f = ausBericht({
      ...bericht,
      projekt: { ...bericht.projekt, waehlbar: false },
    });
    expect(f.altesProjekt).toEqual({ id: 'p1', name: 'M-1 Haus A' });
  });
});

describe('Aufrufe', () => {
  const f = ausBericht(bericht);

  it('sendet beim Wiederholen dieselben IDs', async () => {
    const fetchFn = folge(new Error('netz'), [200, bericht]);
    expect((await speichere(f, fetchFn)).ok).toBe(false);
    expect((await speichere(f, fetchFn)).ok).toBe(true);
    const [eins, zwei] = vi.mocked(fetchFn).mock.calls;
    expect(eins![0]).toBe(zwei![0]);
    expect(eins![1]!.body).toBe(zwei![1]!.body);
    expect(aufrufe(fetchFn)[0]).toBe(`PUT /api/berichte/${bericht.id}`);
  });

  // Die Texte stehen hier wörtlich, damit jede Änderung auffällt (F-17).
  it.each([
    [
      'keine Verbindung',
      new Error('netz'),
      'Keine Verbindung zum Server. Ihre Eingaben sind noch da. Bitte prüfen Sie die Verbindung und versuchen Sie es erneut.',
    ],
    [
      'Server nicht erreichbar',
      [502, {}],
      'Der Server ist gerade nicht erreichbar. Ihre Eingaben sind noch da. Bitte versuchen Sie es in einigen Minuten erneut.',
    ],
    [
      'Sitzung abgelaufen',
      [401, { fehler: 'Nicht angemeldet' }],
      'Ihre Anmeldung ist abgelaufen. Ihre Eingaben sind noch da. Bitte melden Sie sich in einem neuen Tab an und versuchen Sie es hier erneut.',
    ],
    [
      'keine Berechtigung',
      [403, { fehler: 'Nur der Erfasser darf den Bericht bearbeiten' }],
      'Dafür fehlt Ihnen die Berechtigung. Nur wer den Bericht erfasst hat, kann ihn bearbeiten und freigeben.',
    ],
    [
      'Fehler im Server',
      [500, { fehler: 'Fehler im Server' }],
      'Im Server ist ein Fehler aufgetreten. Ihre Eingaben sind noch da. Bitte versuchen Sie es erneut.',
    ],
    [
      'nicht gefunden',
      [404, { fehler: 'Bericht nicht gefunden' }],
      'Dieser Bericht wurde nicht gefunden.',
    ],
    [
      'freigegeben (Text des Servers)',
      [
        409,
        {
          fehler:
            'Der Bericht ist freigegeben und kann nicht mehr geändert werden',
        },
      ],
      'Der Bericht ist freigegeben und kann nicht mehr geändert werden',
    ],
  ] as [string, [number, unknown] | Error, string][])(
    'Speichern, %s: verständlicher Satz, Formular unverändert',
    async (_, antwort, text) => {
      const vorher = structuredClone(f);
      const r = await speichere(f, folge(antwort));
      expect(r).toMatchObject({ ok: false, fehler: text });
      expect(f).toEqual(vorher);
    },
  );

  it('ohne Eingaben (Liste laden) entfällt der Hinweis auf Eingaben', async () => {
    for (const [antwort, text] of [
      [
        new Error('netz'),
        'Keine Verbindung zum Server. Bitte prüfen Sie die Verbindung und versuchen Sie es erneut.',
      ],
      [
        [401, {}],
        'Ihre Anmeldung ist abgelaufen. Bitte melden Sie sich neu an und versuchen Sie es erneut.',
      ],
      [
        [503, {}],
        'Der Server ist gerade nicht erreichbar. Bitte versuchen Sie es in einigen Minuten erneut.',
      ],
    ] as [[number, unknown] | Error, string][]) {
      expect(await ladeAuswahl(folge(antwort))).toMatchObject({
        ok: false,
        fehler: text,
      });
    }
  });

  it('reicht Feldfehler mit Pfad weiter, Meldungen je einmal', async () => {
    const felder = [
      { pfad: 'stunden.0.taetigkeit', meldung: 'a' },
      { pfad: 'stunden.1.taetigkeit', meldung: 'b' },
      { pfad: 'projektId', meldung: 'a' },
    ];
    const r = await speichere(f, folge([400, { fehler: 'a', felder }]));
    expect(r).toEqual({ ok: false, status: 400, fehler: 'a\nb', felder });
  });

  it('speichert vor der Freigabe; ohne Speichern keine Freigabe', async () => {
    const frei = { ...bericht, status: 'freigegeben' };
    const gut = folge([200, bericht], [200, frei]);
    expect((await speichereUndGibFrei(f, gut)).ergebnis).toEqual({
      ok: true,
      daten: frei,
    });
    expect(aufrufe(gut)).toEqual([
      `PUT /api/berichte/${bericht.id}`,
      `POST /api/berichte/${bericht.id}/freigabe`,
    ]);

    const schlecht = folge([400, { fehler: 'x' }]);
    const r = await speichereUndGibFrei(f, schlecht);
    expect(r.ergebnis.ok).toBe(false);
    expect(aufrufe(schlecht)).toHaveLength(1);
  });

  it('merkt sich den gespeicherten Stand, wenn nur die Freigabe scheitert', async () => {
    const r = await speichereUndGibFrei(
      f,
      folge([200, bericht], [400, { fehler: 'Projekt ist nicht wählbar' }]),
    );
    expect(r.ergebnis).toMatchObject({ ok: false, status: 400 });
    expect(r.gespeichert).toEqual(bericht);
  });

  it('409 nach verlorener Antwort: lädt den freigegebenen Stand', async () => {
    const frei = { ...bericht, status: 'freigegeben' };
    const r = await speichereUndGibFrei(
      f,
      folge([409, { fehler: 'gesperrt' }], [200, frei]),
    );
    expect(r.ergebnis).toEqual({ ok: true, daten: frei });
    const ohne = await speichereUndGibFrei(
      f,
      folge([409, { fehler: 'gesperrt' }], new Error('netz')),
    );
    expect(ohne.ergebnis).toMatchObject({ ok: false, fehler: 'gesperrt' });
  });

  it('409 mit anderem freigegebenem Inhalt bleibt ein Fehler', async () => {
    const anders = { ...bericht, status: 'freigegeben', bemerkung: 'anders' };
    const r = await speichereUndGibFrei(
      f,
      folge([409, { fehler: 'gesperrt' }], [200, anders]),
    );
    expect(r.ergebnis).toMatchObject({ ok: false, status: 409 });
  });

  it('lädt die Auswahl', async () => {
    const auswahl = { projekte: [], mitarbeiter: [], geraete: [] };
    expect(await ladeAuswahl(folge([200, auswahl]))).toEqual({
      ok: true,
      daten: auswahl,
    });
  });
});

describe('Wiederfinden', () => {
  it('trägt die ID in der Adresse', () => {
    expect(berichtIdAusHash(berichtHash('abc'))).toBe('abc');
    for (const hash of ['', '#', '#bericht=', '#einladung=abc']) {
      expect(berichtIdAusHash(hash)).toBeNull();
    }
  });

  it('unterscheidet Liste, neuen Bericht, Bericht und Einladung', () => {
    expect(zielAusHash('#bericht=abc')).toEqual({ art: 'bericht', id: 'abc' });
    expect(zielAusHash(NEU_HASH)).toEqual({ art: 'neu' });
    for (const hash of ['', '#', '#bericht=', '#anderes']) {
      expect(zielAusHash(hash)).toEqual({ art: 'liste' });
    }
    expect(zielAusHash('#einladung=abc')).toBeNull();
  });
});

describe('Fehler am Feld', () => {
  let f = mitStunde(leeresFormular(), { id: 'm1', name: 'Mira' });
  f = mitStunde(f, { id: 'm2', name: 'Emil' });
  f = mitBehinderung(f);
  const [s1, s2] = f.stunden.map((z) => z.id);
  const b1 = f.behinderungen[0]!.id;
  const felder = [
    { pfad: 'projektId', meldung: 'Projekt auswählen' },
    {
      pfad: 'stunden.1.taetigkeit',
      meldung: 'Stundenzeile 2: Tätigkeit angeben',
    },
    {
      pfad: 'stunden.0.mitarbeiterId',
      meldung: 'Stundenzeile 1: nicht wählbar',
    },
    { pfad: 'behinderungen.0.art', meldung: 'Behinderung 1: Art auswählen' },
    { pfad: 'entfernt.0', meldung: 'Entfernte Zeile: ungültige ID' },
  ];

  it('ordnet Pfade den Zeilen über deren ID zu', () => {
    expect(feldfehlerZuordnen(f, felder)).toEqual({
      projektId: 'Projekt auswählen',
      [`${s2}.taetigkeit`]: 'Stundenzeile 2: Tätigkeit angeben',
      [s1!]: 'Stundenzeile 1: nicht wählbar',
      [`${b1}.art`]: 'Behinderung 1: Art auswählen',
      'entfernt.0': 'Entfernte Zeile: ungültige ID',
    });
  });

  it('eine Änderung am Feld lässt nur dessen Meldung verschwinden', () => {
    const fehler = feldfehlerZuordnen(f, felder);
    const neu = mitAenderung(f, 'stunden', s2!, { taetigkeit: 'Schalung' });
    expect(Object.keys(ohneBehobene(fehler, f, neu))).toEqual(
      Object.keys(fehler).filter((k) => k !== `${s2}.taetigkeit`),
    );
    const projekt = { ...f, projektId: 'p1' };
    expect(ohneBehobene(fehler, f, projekt)).not.toHaveProperty('projektId');
  });

  it('entfernte Zeilen nehmen ihre Meldungen mit, andere verrutschen nicht', () => {
    const fehler = feldfehlerZuordnen(f, felder);
    const ohneErste = ohneZeile(f, 'stunden', s1!);
    const rest = ohneBehobene(fehler, f, ohneErste);
    expect(rest).not.toHaveProperty(s1!);
    // Die Meldung zur zweiten Zeile hängt weiter an genau dieser Zeile.
    expect(rest[`${s2}.taetigkeit`]).toBe('Stundenzeile 2: Tätigkeit angeben');
  });
});

describe('Übersicht', () => {
  it('sendet nur gesetzte Filter', () => {
    expect(listenUrl(leererFilter)).toBe('/api/berichte');
    expect(
      listenUrl(
        {
          ...leererFilter,
          projektId: 'p',
          von: '2026-10-01',
          status: 'entwurf',
        },
        '2026-10-05_x',
      ),
    ).toBe(
      '/api/berichte?projektId=p&von=2026-10-01&status=entwurf&nach=2026-10-05_x',
    );
  });

  it('lädt eine Seite und meldet Fehler als Ergebnis', async () => {
    const seite = { berichte: [], weiter: null };
    expect(await ladeListe(leererFilter, null, folge([200, seite]))).toEqual({
      ok: true,
      daten: seite,
    });
    expect(
      await ladeListe(
        leererFilter,
        null,
        folge([400, { fehler: 'Bis darf nicht vor Von liegen' }]),
      ),
    ).toMatchObject({ ok: false, fehler: 'Bis darf nicht vor Von liegen' });
  });

  it('verwirft verspätete Antworten älterer Filter', async () => {
    const neueste = nurNeueste();
    let spaet!: (wert: string) => void;
    const alt = neueste(new Promise<string>((ok) => (spaet = ok)));
    const neu = neueste(Promise.resolve('neu'));
    expect(await neu).toBe('neu');
    spaet('alt');
    expect(await alt).toBeNull();
  });
});
