// Schreiben am Tagesbericht: Entwurf speichern und freigeben. Alles läuft in der Transaktion des Aufrufers, samt audit_eintrag (NF-10); jeder Fehler
// rollt alles zurück.
import { and, eq, inArray, isNull } from 'drizzle-orm';
import {
  BerichtFehler,
  gesperrt,
  keineBerechtigung,
  nichtGefunden,
} from './bericht-fehler.js';
import {
  zeilenArten,
  zeilenFehler,
  type BerichtEingabe,
  type Feldfehler,
  type ZeilenArt,
} from './bericht-eingabe.js';
import { ladeKopf } from './bericht-lesen.js';
import type { Tx } from './db.js';
import {
  auditEintrag,
  berichtBehinderung,
  berichtGeraet,
  berichtMaterial,
  berichtStunde,
  geraet,
  mitarbeiter,
  projekt,
  tagesbericht,
} from './schema.js';

type Kopf = NonNullable<Awaited<ReturnType<typeof ladeKopf>>>;

export interface Kontext {
  orgId: string;
  benutzerId: string;
}

// --- Regeln für den Kopf ---

/** 409 geht vor 403: Ein freigegebener Bericht ist für alle eingefroren. */
export function pruefeAenderbar(kopf: Kopf, { benutzerId }: Kontext) {
  if (kopf.status !== 'entwurf') throw gesperrt();
  if (kopf.erfasstVon !== benutzerId) throw keineBerechtigung();
}

/**
 * Sperrt den eigenen Entwurf bis zum Ende der Transaktion und prüft danach
 * erneut: Speichern und Freigeben warten aufeinander. Ohne diese Sperre könnten
 * sich zwei Speichervorgänge über das FOR SHARE im Zeilen-Trigger verklemmen.
 */
export async function sperreEntwurf(
  tx: Tx,
  id: string,
  kontext: Kontext,
): Promise<Kopf> {
  await tx
    .select({ id: tagesbericht.id })
    .from(tagesbericht)
    .where(eq(tagesbericht.id, id))
    .for('no key update');
  const kopf = await ladeKopf(tx, id);
  if (!kopf) throw nichtGefunden();
  pruefeAenderbar(kopf, kontext);
  return kopf;
}

// --- Verweise: nur aktive Stammdaten für neue Verwendungen ---

export interface Verweis {
  id: string;
  /** Fehler, falls die ID nicht wählbar ist. */
  fehler: Feldfehler;
}

export interface Verweise {
  projekt: Verweis[];
  mitarbeiter: Verweis[];
  geraet: Verweis[];
}

/**
 * Unbekannt, fremde Organisation (RLS), archiviert und deaktiviert ergeben
 * denselben Fehler. Die Datenbank sperrt das nicht.
 */
export async function pruefeWaehlbar(tx: Tx, verweise: Verweise) {
  const ids = (liste: Verweis[]) => [...new Set(liste.map((v) => v.id))];
  const waehlbar = new Set<string>();
  const merken = (rows: { id: string }[]) =>
    rows.forEach((r) => waehlbar.add(r.id));
  if (verweise.projekt.length) {
    merken(
      await tx
        .select({ id: projekt.id })
        .from(projekt)
        .where(
          and(
            inArray(projekt.id, ids(verweise.projekt)),
            eq(projekt.status, 'aktiv'),
          ),
        ),
    );
  }
  if (verweise.mitarbeiter.length) {
    merken(
      await tx
        .select({ id: mitarbeiter.id })
        .from(mitarbeiter)
        .where(
          and(
            inArray(mitarbeiter.id, ids(verweise.mitarbeiter)),
            eq(mitarbeiter.aktiv, true),
          ),
        ),
    );
  }
  if (verweise.geraet.length) {
    merken(
      await tx
        .select({ id: geraet.id })
        .from(geraet)
        .where(
          and(inArray(geraet.id, ids(verweise.geraet)), eq(geraet.aktiv, true)),
        ),
    );
  }
  const felder = [
    ...verweise.projekt,
    ...verweise.mitarbeiter,
    ...verweise.geraet,
  ]
    .filter((v) => !waehlbar.has(v.id))
    .map((v) => v.fehler);
  if (felder.length) throw new BerichtFehler(400, felder[0]!.meldung, felder);
}

export const projektFehler: Feldfehler = {
  pfad: 'projektId',
  meldung: 'Projekt ist nicht wählbar',
};

export function verweisVon(
  art: ZeilenArt,
  index: number,
  zeile: Werte,
): { liste: 'mitarbeiter' | 'geraet'; verweis: Verweis } | undefined {
  if (art === 'stunden') {
    return {
      liste: 'mitarbeiter',
      verweis: {
        id: String(zeile.mitarbeiterId),
        fehler: zeilenFehler(
          art,
          index,
          'mitarbeiterId',
          'Mitarbeiter ist nicht wählbar',
        ),
      },
    };
  }
  if (art === 'geraete') {
    return {
      liste: 'geraet',
      verweis: {
        id: String(zeile.geraetId),
        fehler: zeilenFehler(art, index, 'geraetId', 'Gerät ist nicht wählbar'),
      },
    };
  }
  return undefined;
}

// --- Zeilen ---

type Werte = Record<string, unknown>;

// Die vier Zeilentabellen teilen id, org_id, tagesbericht_id und entfernt_am.
// Nur diese Spalten spricht der Code typisiert an, die fachlichen Felder stehen
// je Art in der Liste. Deshalb genügt ein gemeinsamer Tabellentyp.
type ZeilenTabelle = typeof berichtStunde;
const alsZeilen = (tabelle: unknown) => tabelle as ZeilenTabelle;

const zeilenDefs: Record<
  ZeilenArt,
  { tabelle: ZeilenTabelle; felder: string[]; verweisFeld?: string }
> = {
  stunden: {
    tabelle: berichtStunde,
    felder: ['mitarbeiterId', 'taetigkeit', 'stunden', 'zuschlagArt'],
    verweisFeld: 'mitarbeiterId',
  },
  geraete: {
    tabelle: alsZeilen(berichtGeraet),
    felder: ['geraetId', 'stunden'],
    verweisFeld: 'geraetId',
  },
  material: {
    tabelle: alsZeilen(berichtMaterial),
    felder: ['bezeichnung', 'menge', 'einheit'],
  },
  behinderungen: {
    tabelle: alsZeilen(berichtBehinderung),
    felder: ['art', 'ausfallstunden', 'betroffenePersonen', 'beschreibung'],
  },
};

// numeric kommt als Text ('8.00'), die Eingabe als Zahl (8).
const alsZahl = (alt: unknown, neu: unknown) =>
  typeof neu === 'number' && alt !== null ? Number(alt) : alt;

function auswahl(quelle: Werte, felder: string[]): Werte {
  return Object.fromEntries(felder.map((f) => [f, quelle[f]]));
}

function unterschied(alt: Werte, neu: Werte, felder: string[]) {
  const geaendert = felder.filter((f) => alsZahl(alt[f], neu[f]) !== neu[f]);
  if (!geaendert.length) return undefined;
  return {
    vorher: Object.fromEntries(
      geaendert.map((f) => [f, alsZahl(alt[f], neu[f])]),
    ),
    nachher: auswahl(neu, geaendert),
  };
}

interface ZeilenAudit {
  hinzugefuegt: Werte[];
  geaendert: Werte[];
  entfernt: string[];
}

type AlteZeile = Werte & { id: string; entferntAm: Date | null };

/** Alle Zeilen eines Berichts, auch entfernte, nach Art und ID. */
async function ladeAlteZeilen(tx: Tx, berichtId: string) {
  const alt = {} as Record<ZeilenArt, Map<string, AlteZeile>>;
  for (const art of zeilenArten) {
    const { tabelle } = zeilenDefs[art];
    const rows = await tx
      .select()
      .from(tabelle)
      .where(eq(tabelle.tagesberichtId, berichtId));
    alt[art] = new Map(rows.map((r) => [r.id, r as AlteZeile]));
  }
  return alt;
}

type AlteZeilen = Awaited<ReturnType<typeof ladeAlteZeilen>>;

/** Neue Verwendungen: neue Zeilen und geänderte Verweise. */
function neueVerweise(
  eingabe: BerichtEingabe,
  kopf: Kopf | undefined,
  alt: AlteZeilen,
): Verweise {
  const verweise: Verweise = { projekt: [], mitarbeiter: [], geraet: [] };
  if (kopf?.projektId !== eingabe.projektId) {
    verweise.projekt.push({ id: eingabe.projektId, fehler: projektFehler });
  }
  for (const art of zeilenArten) {
    const { verweisFeld } = zeilenDefs[art];
    if (!verweisFeld) continue;
    eingabe[art].forEach((zeile: Werte & { id: string }, index) => {
      const vorher = alt[art].get(zeile.id);
      if (vorher?.entferntAm) return;
      if (vorher && vorher[verweisFeld] === zeile[verweisFeld]) return;
      const v = verweisVon(art, index, zeile)!;
      verweise[v.liste].push(v.verweis);
    });
  }
  return verweise;
}

async function schreibeZeilen(
  tx: Tx,
  eingabe: BerichtEingabe,
  berichtId: string,
  alt: AlteZeilen,
  { orgId }: Kontext,
) {
  const audit: Partial<Record<ZeilenArt, ZeilenAudit>> = {};
  for (const art of zeilenArten) {
    const { tabelle, felder } = zeilenDefs[art];
    const a: ZeilenAudit = { hinzugefuegt: [], geaendert: [], entfernt: [] };

    const entfernen = eingabe.entfernt.filter((id) => {
      const zeile = alt[art].get(id);
      return zeile && !zeile.entferntAm;
    });
    if (entfernen.length) {
      await tx
        .update(tabelle)
        .set({ entferntAm: new Date() })
        .where(and(inArray(tabelle.id, entfernen), isNull(tabelle.entferntAm)));
      a.entfernt = entfernen;
    }

    for (const [index, zeile] of eingabe[art].entries()) {
      const neu: Werte = zeile;
      const vorher = alt[art].get(zeile.id);
      if (!vorher) {
        const werte = { ...auswahl(neu, felder), id: zeile.id };
        const eingefuegt = await tx
          .insert(tabelle)
          .values({
            ...werte,
            orgId,
            tagesberichtId: berichtId,
          } as typeof tabelle.$inferInsert)
          .onConflictDoNothing({ target: tabelle.id })
          .returning({ id: tabelle.id });
        // Die ID gehört zu einem anderen Bericht, vielleicht einem fremden.
        if (!eingefuegt.length) {
          const f = zeilenFehler(art, index, 'id', 'ID ist bereits vergeben');
          throw new BerichtFehler(400, f.meldung, [f]);
        }
        a.hinzugefuegt.push(werte);
      } else if (!vorher.entferntAm) {
        // Entfernte Zeilen kommen durch verspätetes Senden nicht zurück.
        const diff = unterschied(vorher, neu, felder);
        if (diff) {
          await tx
            .update(tabelle)
            .set(diff.nachher)
            .where(eq(tabelle.id, zeile.id));
          a.geaendert.push({ id: zeile.id, ...diff });
        }
      }
    }
    if (a.hinzugefuegt.length || a.geaendert.length || a.entfernt.length) {
      audit[art] = a;
    }
  }
  return audit;
}

// --- Audit ---

export async function schreibeAudit(
  tx: Tx,
  { orgId, benutzerId }: Kontext,
  berichtId: string,
  aktion: 'angelegt' | 'geaendert' | 'freigegeben',
  nutzdatenJson: Werte,
) {
  await tx.insert(auditEintrag).values({
    orgId,
    benutzerId,
    entitaet: 'tagesbericht',
    entitaetId: berichtId,
    aktion,
    nutzdatenJson,
  });
}

// --- Speichern ---

const kopfFelder = [
  'projektId',
  'berichtsdatum',
  'wetterText',
  'temperaturC',
  'bemerkung',
  'vorkommnisse',
] as const;

/**
 * Legt den Bericht an oder ändert den Entwurf. Wiederholtes Senden derselben
 * Eingabe ändert nichts und schreibt kein weiteres Audit.
 * `vorhanden` ist der sichtbare Bericht, schon geprüft (pruefeAenderbar).
 */
export async function speichereEntwurf(
  tx: Tx,
  id: string,
  eingabe: BerichtEingabe,
  vorhanden: Kopf | undefined,
  kontext: Kontext,
): Promise<{ angelegt: boolean }> {
  const felder: string[] = [...kopfFelder];
  let kopf = vorhanden;
  let angelegt = false;
  const kopfWerte = {
    ...eingabe,
    temperaturC:
      eingabe.temperaturC === null ? null : String(eingabe.temperaturC),
  };
  const neuerKopf = auswahl(kopfWerte, felder) as Pick<
    typeof kopfWerte,
    (typeof kopfFelder)[number]
  >;

  if (!kopf) {
    await pruefeWaehlbar(tx, {
      projekt: [{ id: eingabe.projektId, fehler: projektFehler }],
      mitarbeiter: [],
      geraet: [],
    });
    const eingefuegt = await tx
      .insert(tagesbericht)
      .values({
        ...neuerKopf,
        id,
        orgId: kontext.orgId,
        erfasstVon: kontext.benutzerId,
      })
      // Ohne Ziel: Neben dem Primärschlüssel ist (org_id, id) eindeutig. Bei
      // gleichzeitigem Senden meldet sich mal der eine, mal der andere Index.
      .onConflictDoNothing()
      .returning({ id: tagesbericht.id });
    // Ohne Treffer gibt es die ID schon: gerade gleichzeitig gesendet (dann
    // weiter wie beim Ändern) oder für diesen Benutzer unsichtbar (404 aus
    // sperreEntwurf).
    angelegt = eingefuegt.length > 0;
  }
  if (!angelegt) kopf = await sperreEntwurf(tx, id, kontext);

  const alt = await ladeAlteZeilen(tx, id);
  await pruefeWaehlbar(tx, neueVerweise(eingabe, kopf, alt));

  const zeilen = await schreibeZeilen(tx, eingabe, id, alt, kontext);
  const diff = angelegt
    ? undefined
    : unterschied(kopf as Werte, eingabe as Werte, felder);
  if (diff) {
    await tx
      .update(tagesbericht)
      .set(auswahl(neuerKopf, Object.keys(diff.nachher)))
      .where(eq(tagesbericht.id, id));
  }

  if (angelegt) {
    await schreibeAudit(tx, kontext, id, 'angelegt', {
      kopf: auswahl(eingabe as Werte, felder),
      zeilen,
    });
  } else if (diff || Object.keys(zeilen).length) {
    await schreibeAudit(tx, kontext, id, 'geaendert', { kopf: diff, zeilen });
  }
  return { angelegt };
}

// --- Freigeben ---

/** Nur durch den Erfasser; danach ist der Bericht eingefroren (R-5.1). */
export async function gibFrei(tx: Tx, id: string, kontext: Kontext) {
  const kopf = await sperreEntwurf(tx, id, kontext);
  await pruefeWaehlbar(tx, await alleVerweise(tx, kopf));
  await tx
    .update(tagesbericht)
    .set({ status: 'freigegeben' })
    .where(eq(tagesbericht.id, id));
  await schreibeAudit(tx, kontext, id, 'freigegeben', {
    vorher: { status: kopf.status },
    nachher: { status: 'freigegeben' },
  });
}

/** Verweise aller nicht entfernten Zeilen, nummeriert wie in der Anzeige. */
async function alleVerweise(tx: Tx, kopf: Kopf): Promise<Verweise> {
  const verweise: Verweise = {
    projekt: [{ id: kopf.projektId, fehler: projektFehler }],
    mitarbeiter: [],
    geraet: [],
  };
  const alt = await ladeAlteZeilen(tx, kopf.id);
  for (const art of zeilenArten) {
    [...alt[art].values()]
      .filter((zeile) => !zeile.entferntAm)
      .sort((x, y) => (x.id < y.id ? -1 : 1))
      .forEach((zeile, index) => {
        const v = verweisVon(art, index, zeile);
        if (v) verweise[v.liste].push(v.verweis);
      });
  }
  return verweise;
}
