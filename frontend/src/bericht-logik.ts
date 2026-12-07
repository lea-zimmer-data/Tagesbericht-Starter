// Logik zum Erfassen eines Tagesberichts, ohne React: IDs, Formularzustand,
// Aufrufe. Geprüft wird die Eingabe im Backend; hier steht keine zweite Fassung
// der Regeln.

export interface Auswahl {
  projekte: { id: string; nummer: string; name: string }[];
  mitarbeiter: { id: string; name: string }[];
  geraete: { id: string; kennung: string; bezeichnung: string }[];
}

export const behinderungArten = {
  wetter: 'Wetter',
  leitungsfund: 'Leitungsfund',
  lieferung: 'Lieferung',
  genehmigung: 'Genehmigung',
  sonstiges: 'Sonstiges',
} as const;
export type BehinderungArt = keyof typeof behinderungArten;

/** Antwort des Backends. */
export interface Bericht {
  id: string;
  status: 'entwurf' | 'freigegeben' | 'storniert';
  eigener: boolean;
  erfasstVon: string;
  freigegebenAm: string | null;
  projektId: string;
  projekt: { nummer: string; name: string; waehlbar: boolean };
  berichtsdatum: string;
  wetterText: string | null;
  temperaturC: number | null;
  bemerkung: string | null;
  vorkommnisse: string | null;
  stunden: {
    id: string;
    mitarbeiterId: string;
    mitarbeiterName: string;
    waehlbar: boolean;
    taetigkeit: string;
    stunden: number;
    zuschlagArt: string | null;
  }[];
  geraete: {
    id: string;
    geraetId: string;
    geraetName: string;
    waehlbar: boolean;
    stunden: number;
  }[];
  material: {
    id: string;
    bezeichnung: string;
    menge: number;
    einheit: string;
  }[];
  behinderungen: {
    id: string;
    art: BehinderungArt;
    ausfallstunden: number;
    betroffenePersonen: number;
    beschreibung: string;
  }[];
}

// Formularzustand: Zahlen bleiben Text, damit Getipptes nie verloren geht.
export interface StundenZeile {
  id: string;
  mitarbeiterId: string;
  name: string;
  waehlbar: boolean;
  taetigkeit: string;
  stunden: string;
  zuschlagArt: string;
}
export interface GeraetZeile {
  id: string;
  geraetId: string;
  name: string;
  waehlbar: boolean;
  stunden: string;
}
export interface MaterialZeile {
  id: string;
  bezeichnung: string;
  menge: string;
  einheit: string;
}
export interface BehinderungZeile {
  id: string;
  art: BehinderungArt | '';
  ausfallstunden: string;
  betroffenePersonen: string;
  beschreibung: string;
}

export interface Formular {
  id: string;
  projektId: string;
  /** Nur gesetzt, wenn das Projekt nicht mehr zur Auswahl steht. */
  altesProjekt: { id: string; name: string } | null;
  berichtsdatum: string;
  wetterText: string;
  temperaturC: string;
  bemerkung: string;
  vorkommnisse: string;
  stunden: StundenZeile[];
  geraete: GeraetZeile[];
  material: MaterialZeile[];
  behinderungen: BehinderungZeile[];
  entfernt: string[];
}

export type ZeilenArt = 'stunden' | 'geraete' | 'material' | 'behinderungen';

/**
 * UUIDv7 (RFC 9562). Nicht crypto.randomUUID: Das liefert Version 4 und fehlt
 * ohne HTTPS, etwa beim Test mit dem Smartphone im lokalen Netz.
 */
export function uuidv7(jetzt: number = Date.now()): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let zeit = jetzt;
  for (let i = 5; i >= 0; i--) {
    bytes[i] = zeit % 256;
    zeit = Math.floor(zeit / 256);
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
    '',
  );
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

/** Heutiges Datum in Ortszeit. toISOString wäre nachts noch der Vortag. */
export function heute(jetzt: Date = new Date()): string {
  const zwei = (n: number) => String(n).padStart(2, '0');
  return `${jetzt.getFullYear()}-${zwei(jetzt.getMonth() + 1)}-${zwei(jetzt.getDate())}`;
}

/** Text als Zahl, Komma erlaubt. Nicht lesbar: der Text selbst (Backend meldet). */
export function zahl(text: string): number | string | null {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : text;
}

const alsText = (n: number | null) =>
  n === null ? '' : String(n).replace('.', ',');

export function leeresFormular(): Formular {
  return {
    id: uuidv7(),
    projektId: '',
    altesProjekt: null,
    berichtsdatum: heute(),
    wetterText: '',
    temperaturC: '',
    bemerkung: '',
    vorkommnisse: '',
    stunden: [],
    geraete: [],
    material: [],
    behinderungen: [],
    entfernt: [],
  };
}

export function ausBericht(b: Bericht): Formular {
  return {
    id: b.id,
    projektId: b.projektId,
    altesProjekt: b.projekt.waehlbar
      ? null
      : { id: b.projektId, name: `${b.projekt.nummer} ${b.projekt.name}` },
    berichtsdatum: b.berichtsdatum,
    wetterText: b.wetterText ?? '',
    temperaturC: alsText(b.temperaturC),
    bemerkung: b.bemerkung ?? '',
    vorkommnisse: b.vorkommnisse ?? '',
    stunden: b.stunden.map((z) => ({
      id: z.id,
      mitarbeiterId: z.mitarbeiterId,
      name: z.mitarbeiterName,
      waehlbar: z.waehlbar,
      taetigkeit: z.taetigkeit,
      stunden: alsText(z.stunden),
      zuschlagArt: z.zuschlagArt ?? '',
    })),
    geraete: b.geraete.map((z) => ({
      id: z.id,
      geraetId: z.geraetId,
      name: z.geraetName,
      waehlbar: z.waehlbar,
      stunden: alsText(z.stunden),
    })),
    material: b.material.map((z) => ({ ...z, menge: alsText(z.menge) })),
    behinderungen: b.behinderungen.map((z) => ({
      ...z,
      ausfallstunden: alsText(z.ausfallstunden),
      betroffenePersonen: String(z.betroffenePersonen),
    })),
    entfernt: [],
  };
}

export function alsBody(f: Formular) {
  return {
    projektId: f.projektId,
    berichtsdatum: f.berichtsdatum,
    wetterText: f.wetterText,
    temperaturC: zahl(f.temperaturC),
    bemerkung: f.bemerkung,
    vorkommnisse: f.vorkommnisse,
    stunden: f.stunden.map((z) => ({
      id: z.id,
      mitarbeiterId: z.mitarbeiterId,
      taetigkeit: z.taetigkeit,
      stunden: zahl(z.stunden),
      zuschlagArt: z.zuschlagArt,
    })),
    geraete: f.geraete.map((z) => ({
      id: z.id,
      geraetId: z.geraetId,
      stunden: zahl(z.stunden),
    })),
    material: f.material.map((z) => ({ ...z, menge: zahl(z.menge) })),
    behinderungen: f.behinderungen.map((z) => ({
      ...z,
      ausfallstunden: zahl(z.ausfallstunden),
      betroffenePersonen: zahl(z.betroffenePersonen),
    })),
    entfernt: f.entfernt,
  };
}

/** Übernimmt Tätigkeit, Stunden und Zuschlag der letzten Zeile. */
export function mitStunde(
  f: Formular,
  m: { id: string; name: string },
): Formular {
  const letzte = f.stunden.at(-1);
  return {
    ...f,
    stunden: [
      ...f.stunden,
      {
        id: uuidv7(),
        mitarbeiterId: m.id,
        name: m.name,
        waehlbar: true,
        taetigkeit: letzte?.taetigkeit ?? '',
        stunden: letzte?.stunden ?? '',
        zuschlagArt: letzte?.zuschlagArt ?? '',
      },
    ],
  };
}

export function mitGeraet(
  f: Formular,
  g: { id: string; bezeichnung: string },
): Formular {
  return {
    ...f,
    geraete: [
      ...f.geraete,
      {
        id: uuidv7(),
        geraetId: g.id,
        name: g.bezeichnung,
        waehlbar: true,
        stunden: f.geraete.at(-1)?.stunden ?? '',
      },
    ],
  };
}

export function mitMaterial(f: Formular): Formular {
  return {
    ...f,
    material: [
      ...f.material,
      { id: uuidv7(), bezeichnung: '', menge: '', einheit: '' },
    ],
  };
}

export function mitBehinderung(f: Formular): Formular {
  return {
    ...f,
    behinderungen: [
      ...f.behinderungen,
      {
        id: uuidv7(),
        art: '',
        ausfallstunden: '',
        betroffenePersonen: '',
        beschreibung: '',
      },
    ],
  };
}

/** Entfernte Zeilen meldet das Formular ausdrücklich; nie gespeicherte schaden nicht. */
export function ohneZeile(f: Formular, art: ZeilenArt, id: string): Formular {
  return {
    ...f,
    [art]: f[art].filter((z) => z.id !== id),
    entfernt: [...f.entfernt, id],
  };
}

export function mitAenderung<A extends ZeilenArt>(
  f: Formular,
  art: A,
  id: string,
  werte: Partial<Formular[A][number]>,
): Formular {
  return {
    ...f,
    [art]: f[art].map((z) => (z.id === id ? { ...z, ...werte } : z)),
  };
}

// --- Fehler am Feld ---

/**
 * Feldfehler je Schlüssel: Kopffelder unter ihrem Namen („projektId“),
 * Zeilenfelder unter „<Zeilen-ID>.<Feld>“, Fehler der ganzen Zeile (etwa ein
 * nicht mehr wählbarer Mitarbeiter) unter der Zeilen-ID allein. Über die ID
 * statt den Index: Entfernt jemand eine Zeile, verrutschen die Meldungen nicht.
 */
export type FeldfehlerJeFeld = Record<string, string>;

const ZEILENFELDER: Record<ZeilenArt, string[]> = {
  stunden: ['taetigkeit', 'stunden', 'zuschlagArt'],
  geraete: ['stunden'],
  material: ['bezeichnung', 'menge', 'einheit'],
  behinderungen: [
    'art',
    'ausfallstunden',
    'betroffenePersonen',
    'beschreibung',
  ],
};

/** Ordnet die Pfade des Backends („stunden.1.taetigkeit“) dem Formular zu. */
export function feldfehlerZuordnen(
  f: Formular,
  felder: Feldfehler[],
): FeldfehlerJeFeld {
  const ergebnis: FeldfehlerJeFeld = {};
  for (const { pfad, meldung } of felder) {
    const [art, index, feld] = pfad.split('.');
    const zeile = (f[art as ZeilenArt] as { id: string }[] | undefined)?.[
      Number(index)
    ];
    const schluessel = zeile
      ? feld && ZEILENFELDER[art as ZeilenArt].includes(feld)
        ? `${zeile.id}.${feld}`
        : zeile.id
      : pfad;
    ergebnis[schluessel] ??= meldung;
  }
  return ergebnis;
}

const KOPFFELDER = [
  'projektId',
  'berichtsdatum',
  'wetterText',
  'temperaturC',
  'bemerkung',
  'vorkommnisse',
] as const;

/** Zeile zu einer ID, gleich welcher Art; undefined, wenn es sie nicht gibt. */
function zeileZu(f: Formular, id: string) {
  for (const art of Object.keys(ZEILENFELDER) as ZeilenArt[]) {
    const zeile = (f[art] as unknown as Record<string, unknown>[]).find(
      (z) => z.id === id,
    );
    if (zeile) return zeile;
  }
  return undefined;
}

/**
 * Meldungen zu Feldern, die seitdem geändert wurden, und zu entfernten Zeilen
 * fallen weg. Meldungen ohne eigenes Feld bleiben bis zum nächsten Senden.
 */
export function ohneBehobene(
  fehler: FeldfehlerJeFeld,
  alt: Formular,
  neu: Formular,
): FeldfehlerJeFeld {
  const gleich = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  return Object.fromEntries(
    Object.entries(fehler).filter(([schluessel]) => {
      if ((KOPFFELDER as readonly string[]).includes(schluessel)) {
        const k = schluessel as (typeof KOPFFELDER)[number];
        return gleich(alt[k], neu[k]);
      }
      const [id, feld] = schluessel.split('.');
      const vorher = zeileZu(alt, id!);
      if (!vorher) return true;
      const nachher = zeileZu(neu, id!);
      if (!nachher) return false;
      return feld
        ? gleich(vorher[feld], nachher[feld])
        : gleich(vorher, nachher);
    }),
  );
}

// --- Aufrufe ---

/** Meldung des Backends zu einem Feld, z. B. pfad „stunden.1.taetigkeit“. */
export interface Feldfehler {
  pfad: string;
  meldung: string;
}

export type Ergebnis<T> =
  | { ok: true; daten: T }
  | { ok: false; status: number; fehler: string; felder?: Feldfehler[] };

const ZEITLIMIT_MS = 20_000;

const EINGABEN = ' Ihre Eingaben sind noch da.';

/**
 * Ein verständlicher Satz je Störung statt eines technischen Fehlers (F-17).
 * Mit Eingaben: Der Satz sagt, dass nichts verloren ist (NF-5).
 */
export function stoerungsText(
  fall: 'verbindung' | 'server' | 'sitzung' | 'berechtigung' | 'intern',
  mitEingaben: boolean,
): string {
  const e = mitEingaben ? EINGABEN : '';
  switch (fall) {
    case 'verbindung':
      return `Keine Verbindung zum Server.${e} Bitte prüfen Sie die Verbindung und versuchen Sie es erneut.`;
    case 'server':
      return `Der Server ist gerade nicht erreichbar.${e} Bitte versuchen Sie es in einigen Minuten erneut.`;
    case 'sitzung':
      return `Ihre Anmeldung ist abgelaufen.${e} Bitte melden Sie sich ${
        mitEingaben
          ? 'in einem neuen Tab an und versuchen Sie es hier'
          : 'neu an und versuchen Sie es'
      } erneut.`;
    case 'berechtigung':
      return 'Dafür fehlt Ihnen die Berechtigung. Nur wer den Bericht erfasst hat, kann ihn bearbeiten und freigeben.';
    case 'intern':
      return `Im Server ist ein Fehler aufgetreten.${e} Bitte versuchen Sie es erneut.`;
  }
}

export const NICHT_GEFUNDEN = 'Dieser Bericht wurde nicht gefunden.';

/**
 * Wirft nie: Fehler kommen als Ergebnis, das Formular bleibt stehen (NF-5).
 * mitEingaben: Aufrufe, die Eingaben senden (Speichern, Freigeben).
 */
async function aufruf<T>(
  url: string,
  init: RequestInit,
  fetchFn: typeof fetch,
  mitEingaben = false,
): Promise<Ergebnis<T>> {
  const fehler = (status: number, text: string) =>
    ({ ok: false, status, fehler: text }) as const;
  let res: Response;
  try {
    res = await fetchFn(url, {
      ...init,
      signal: AbortSignal.timeout(ZEITLIMIT_MS),
    });
    if (res.ok) return { ok: true, daten: (await res.json()) as T };
  } catch {
    return fehler(0, stoerungsText('verbindung', mitEingaben));
  }
  if (res.status === 401) {
    return fehler(401, stoerungsText('sitzung', mitEingaben));
  }
  if (res.status === 403) {
    return fehler(403, stoerungsText('berechtigung', mitEingaben));
  }
  if (res.status === 404) return fehler(404, NICHT_GEFUNDEN);
  // Ohne Backend antwortet der Proxy selbst, ohne Text für den Nutzer.
  if (res.status >= 502 && res.status <= 504) {
    return fehler(res.status, stoerungsText('server', mitEingaben));
  }
  if (res.status >= 500) {
    return fehler(res.status, stoerungsText('intern', mitEingaben));
  }
  const body = (await res.json().catch(() => ({}))) as {
    fehler?: string;
    felder?: Feldfehler[];
  };
  const felder = body.felder ?? [];
  return {
    ...fehler(
      res.status,
      felder.length
        ? [...new Set(felder.map((f) => f.meldung))].join('\n')
        : (body.fehler ?? stoerungsText('intern', mitEingaben)),
    ),
    ...(felder.length ? { felder } : {}),
  };
}

export function ladeAuswahl(fetchFn: typeof fetch = fetch) {
  return aufruf<Auswahl>('/api/auswahl', {}, fetchFn);
}

export function ladeBericht(id: string, fetchFn: typeof fetch = fetch) {
  return aufruf<Bericht>(
    `/api/berichte/${encodeURIComponent(id)}`,
    {},
    fetchFn,
  );
}

/** Wiederholbar: Die IDs stehen im Formular fest. */
export function speichere(f: Formular, fetchFn: typeof fetch = fetch) {
  return aufruf<Bericht>(
    `/api/berichte/${encodeURIComponent(f.id)}`,
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(alsBody(f)),
    },
    fetchFn,
    true,
  );
}

/**
 * Speichert und gibt frei. `gespeichert` ist der zuletzt bestätigte Stand, auch
 * wenn die Freigabe danach scheitert.
 */
export async function speichereUndGibFrei(
  f: Formular,
  fetchFn: typeof fetch = fetch,
): Promise<{ ergebnis: Ergebnis<Bericht>; gespeichert?: Bericht }> {
  const gespeichert = await speichere(f, fetchFn);
  if (!gespeichert.ok) {
    return { ergebnis: await nachSperre(f, gespeichert, fetchFn) };
  }
  const frei = await aufruf<Bericht>(
    `/api/berichte/${encodeURIComponent(f.id)}/freigabe`,
    { method: 'POST' },
    fetchFn,
    true,
  );
  return {
    ergebnis: frei.ok
      ? frei
      : await nachSperre(ausBericht(gespeichert.daten), frei, fetchFn),
    gespeichert: gespeichert.daten,
  };
}

/** Vergleichbarer Inhalt, unabhängig von Zeilenfolge und Leerzeichen am Rand. */
function inhalt(f: Formular): string {
  const nachId = (x: { id: string }, y: { id: string }) =>
    x.id < y.id ? -1 : 1;
  const b = alsBody(f);
  return JSON.stringify(
    {
      ...b,
      stunden: b.stunden.sort(nachId),
      geraete: b.geraete.sort(nachId),
      material: b.material
        .sort(nachId)
        .map(({ id, bezeichnung, menge, einheit }) => [
          id,
          bezeichnung,
          menge,
          einheit,
        ]),
      behinderungen: b.behinderungen
        .sort(nachId)
        .map((z) => [
          z.id,
          z.art,
          z.ausfallstunden,
          z.betroffenePersonen,
          z.beschreibung,
        ]),
      entfernt: [],
    },
    (_, v: unknown) => (typeof v === 'string' ? v.trim() : v),
  );
}

/**
 * 409 nach verlorener Antwort: War die Freigabe schon durch, ist der
 * freigegebene Bericht das richtige Ergebnis. Nur bei gleichem Inhalt: Hat ein
 * anderes Gerät etwas anderes freigegeben, bleiben Fehler und Eingaben stehen.
 */
async function nachSperre(
  f: Formular,
  fehler: Ergebnis<Bericht>,
  fetchFn: typeof fetch,
): Promise<Ergebnis<Bericht>> {
  if (fehler.ok || fehler.status !== 409) return fehler;
  const stand = await ladeBericht(f.id, fetchFn);
  return stand.ok &&
    stand.daten.status === 'freigegeben' &&
    inhalt(ausBericht(stand.daten)) === inhalt(f)
    ? stand
    : fehler;
}

export const datumDe = (iso: string) => iso.split('-').reverse().join('.');

/** Mit Wochentag, z. B. „Mo., 05.10.2026“. */
export const datumMitTag = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('de-DE', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  });

export const stundenDe = (n: number) =>
  `${n.toLocaleString('de-DE', { maximumFractionDigits: 2 })} h`;

export const behinderungenDe = (n: number) =>
  n === 0 ? 'keine' : n === 1 ? '1 Behinderung' : `${n} Behinderungen`;

// --- Wiederfinden ---

const PRAEFIX = '#bericht=';

export function berichtIdAusHash(hash: string): string | null {
  return hash.startsWith(PRAEFIX) ? hash.slice(PRAEFIX.length) || null : null;
}

export const berichtHash = (id: string) => PRAEFIX + id;

/** Adresse eines noch nie gespeicherten Berichts. */
export const NEU_HASH = '#neuer-bericht';

export type Ziel =
  { art: 'liste' | 'neu' | 'auswertung' } | { art: 'bericht'; id: string };

/** Adresse der Behinderungsübersicht. */
export const AUSWERTUNG_HASH = '#behinderungen';

/** Was die Adresse zeigt. null: gehört nicht hierher (Einladungslink). */
export function zielAusHash(hash: string): Ziel | null {
  const id = berichtIdAusHash(hash);
  if (id) return { art: 'bericht', id };
  if (hash === NEU_HASH) return { art: 'neu' };
  if (hash === AUSWERTUNG_HASH) return { art: 'auswertung' };
  return hash.startsWith('#einladung=') ? null : { art: 'liste' };
}

// --- Übersicht (F-09) ---

export interface ListenEintrag {
  id: string;
  berichtsdatum: string;
  status: Bericht['status'];
  erfasstVon: string;
  eigener: boolean;
  projekt: { nummer: string; name: string; archiviert: boolean };
  /** Ohne entfernte Zeilen. */
  stundenSumme: number;
  /** Anzahl, ohne entfernte Zeilen. */
  behinderungen: number;
}

export interface ListenSeite {
  berichte: ListenEintrag[];
  /** Schlüssel der nächsten Seite. */
  weiter: string | null;
}

export interface Filterwerte {
  projekte: {
    id: string;
    nummer: string;
    name: string;
    archiviert: boolean;
  }[];
  mitarbeiter: { id: string; name: string; aktiv: boolean }[];
}

/** Leerer Text heißt: nicht filtern. */
export interface Filter {
  projektId: string;
  von: string;
  bis: string;
  mitarbeiterId: string;
  status: string;
}

export const leererFilter: Filter = {
  projektId: '',
  von: '',
  bis: '',
  mitarbeiterId: '',
  status: '',
};

export const statusNamen: Record<Bericht['status'], string> = {
  entwurf: 'Entwurf',
  freigegeben: 'Freigegeben',
  storniert: 'Storniert',
};

export function listenUrl(filter: Filter, nach: string | null = null): string {
  const query = new URLSearchParams();
  for (const [name, wert] of Object.entries(filter)) {
    if (wert) query.set(name, wert);
  }
  if (nach) query.set('nach', nach);
  const text = query.toString();
  return text ? `/api/berichte?${text}` : '/api/berichte';
}

export function ladeListe(
  filter: Filter,
  nach: string | null = null,
  fetchFn: typeof fetch = fetch,
) {
  return aufruf<ListenSeite>(listenUrl(filter, nach), {}, fetchFn);
}

export function ladeFilterwerte(fetchFn: typeof fetch = fetch) {
  return aufruf<Filterwerte>('/api/berichtsfilter', {}, fetchFn);
}

/**
 * Verwirft verspätete Antworten: Liefert null, wenn inzwischen eine neuere
 * Anfrage gestellt wurde.
 */
export function nurNeueste() {
  let letzte = 0;
  return async <T>(antwort: Promise<T>): Promise<T | null> => {
    const meine = ++letzte;
    const wert = await antwort;
    return meine === letzte ? wert : null;
  };
}

// --- Behinderungsübersicht (F-16) ---

export interface Summe {
  anzahl: number;
  ausfallstunden: number;
  personenstunden: number;
}

export interface Auswertung {
  zeilen: {
    id: string;
    berichtId: string;
    berichtsdatum: string;
    projekt: { nummer: string; name: string; archiviert: boolean };
    art: BehinderungArt;
    ausfallstunden: number;
    betroffenePersonen: number;
    personenstunden: number;
    beschreibung: string;
  }[];
  summen: { jeArt: (Summe & { art: BehinderungArt })[]; gesamt: Summe };
  /** Mitarbeiter: Die Summen enthalten nur eigene Berichte. */
  nurEigene: boolean;
}

/** Leerer Text heißt: nicht filtern. */
export interface AuswertungsFilter {
  projektId: string;
  von: string;
  bis: string;
  art: string;
}

export const leererAuswertungsFilter: AuswertungsFilter = {
  projektId: '',
  von: '',
  bis: '',
  art: '',
};

export function auswertungUrl(filter: AuswertungsFilter): string {
  const query = new URLSearchParams();
  for (const [name, wert] of Object.entries(filter)) {
    if (wert) query.set(name, wert);
  }
  const text = query.toString();
  return text ? `/api/behinderungen?${text}` : '/api/behinderungen';
}

export function ladeAuswertung(
  filter: AuswertungsFilter,
  fetchFn: typeof fetch = fetch,
) {
  return aufruf<Auswertung>(auswertungUrl(filter), {}, fetchFn);
}

/** Alle fünf Arten in fester Reihenfolge, fehlende mit 0. */
export function stundenJeArt(
  jeArt: Auswertung['summen']['jeArt'],
): { art: BehinderungArt; stunden: number }[] {
  return (Object.keys(behinderungArten) as BehinderungArt[]).map((art) => ({
    art,
    stunden: jeArt.find((s) => s.art === art)?.ausfallstunden ?? 0,
  }));
}

/**
 * Obergrenze und Schrittweite der Achse: höchstens fünf Teilstriche auf
 * runden Werten (1, 2, 5 mal Zehnerpotenz).
 */
export function achse(maximum: number): { bis: number; schritt: number } {
  if (maximum <= 0) return { bis: 1, schritt: 1 };
  const roh = maximum / 5;
  const zehner = 10 ** Math.floor(Math.log10(roh));
  const schritt =
    [1, 2, 5, 10].map((f) => f * zehner).find((s) => s >= roh) ?? 10 * zehner;
  // Kleine Toleranz: 0.4 / 0.1 ist in Gleitkomma 4.000000000000001.
  const teile = Math.ceil(maximum / schritt - 1e-9);
  return { bis: Number((teile * schritt).toPrecision(12)), schritt };
}

export const zahlDe = (n: number) =>
  n.toLocaleString('de-DE', { maximumFractionDigits: 2 });
