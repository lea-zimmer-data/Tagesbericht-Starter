// Erfundene Demo-Berichte für zwei Organisationen, sechs Baustellen und drei
// Monate. Reine Erzeugung: fester Startwert, also bei jedem Lauf dasselbe.
// Geschrieben wird als Anwendungsrolle unter allen Datenbankregeln.
import { eq } from 'drizzle-orm';
import {
  zeilenArten,
  type BerichtEingabe,
  type ZeilenArt,
} from './bericht-eingabe.js';
import { schreibeAudit } from './bericht-schreiben.js';
import { withOrg, type Db } from './db.js';
import type { DemoOrg } from './demo-daten.js';
import {
  berichtBehinderung,
  berichtGeraet,
  berichtMaterial,
  berichtStunde,
  tagesbericht,
} from './schema.js';

export const VON = '2026-09-01';
export const BIS = '2026-11-30';
/** Werktage je Baustelle: 4 × 57 und 2 × 36 ergeben 300. */
const JE_AKTIVER = 57;
const JE_ARCHIVIERTER = 36;
const STARTWERT = 20261130;

export const anlaesse = [
  'starkregen',
  'leitungsfund',
  'lieferverzug',
  'genehmigung',
  'kampfmittel',
] as const;
type Anlass = (typeof anlaesse)[number];

export interface DemoBericht {
  id: string;
  /** Stelle in DemoOrg.benutzer. */
  erfasser: number;
  freigegeben: boolean;
  eingabe: BerichtEingabe;
  anlaesse: Anlass[];
}

// --- Zufall mit festem Startwert (mulberry32) ---

function zufall(startwert: number) {
  let z = startwert >>> 0;
  const zahl = () => {
    z = (z + 0x6d2b79f5) >>> 0;
    let t = z;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const ganz = (von: number, bis: number) =>
    von + Math.floor(zahl() * (bis - von + 1));
  const aus = <T>(liste: readonly T[]): T => liste[ganz(0, liste.length - 1)]!;
  const mischen = <T>(liste: readonly T[]): T[] => {
    const m = [...liste];
    for (let i = m.length - 1; i > 0; i--) {
      const k = ganz(0, i);
      [m[i], m[k]] = [m[k]!, m[i]!];
    }
    return m;
  };
  /** UUIDv7 mit der angegebenen Zeit, der Rest aus diesem Zufall. */
  const uuidv7 = (ms: number) => {
    const hex = (n: number, stellen: number) =>
      n.toString(16).padStart(stellen, '0');
    const t = hex(ms, 12);
    return `${t.slice(0, 8)}-${t.slice(8)}-7${hex(ganz(0, 0xfff), 3)}-${hex(
      0x8000 | ganz(0, 0x3fff),
      4,
    )}-${hex(ganz(0, 0xffffff), 6)}${hex(ganz(0, 0xffffff), 6)}`;
  };
  return { zahl, ganz, aus, mischen, uuidv7 };
}
type Zufall = ReturnType<typeof zufall>;

// --- Inhalte je Baustelle ---

interface Profil {
  taetigkeiten: string[];
  orte: string[];
  /** Orte mit Erdarbeiten; leer: kein Kampfmittelverdacht. */
  erde: string[];
  /** Was geliefert wird: Bezeichnung, Einheit, kleinste und größte Menge. */
  material: [string, string, number, number][];
  leitungen: string[];
}

// Schlüssel ist die Projektnummer aus demo-daten.ts.
const profile: Record<string, Profil> = {
  'M-2601': {
    taetigkeiten: [
      'Wandschalung stellen',
      'Bewehrung Decke verlegen',
      'Deckenbeton einbauen',
      'Mauerwerk Innenwände',
      'Ausschalen und Reinigen',
      'Treppenläufe versetzen',
    ],
    orte: [
      'im 1. Obergeschoss',
      'im 2. Obergeschoss',
      'im Treppenhaus Nord',
      'an der Giebelwand Süd',
      'auf der Decke über Erdgeschoss',
    ],
    erde: ['an der Tiefgaragenrampe', 'im Arbeitsraum Ostseite'],
    material: [
      ['Beton C25/30', 'm3', 4, 38],
      ['Betonstahlmatten', 't', 1, 6],
      ['Kalksandstein', 'Pal', 2, 14],
      ['Fertigteiltreppe', 'St', 1, 2],
    ],
    leitungen: ['eine Baustromleitung', 'ein altes Telefonkabel'],
  },
  'M-2602': {
    taetigkeiten: [
      'Fundamente schalen',
      'Bodenplatte bewehren',
      'Streifenfundamente betonieren',
      'Abdichtung Sockel',
      'Mauerwerk Klassentrakt',
      'Perimeterdämmung anbringen',
    ],
    orte: [
      'am Klassentrakt West',
      'am Verbindungsgang',
      'in Achse C',
      'an der Pausenhofseite',
      'im Technikraum',
    ],
    erde: ['in der Baugrube West', 'am Fundamentgraben Achse B'],
    material: [
      ['Beton C30/37', 'm3', 3, 30],
      ['Dämmplatten', 'm2', 20, 160],
      ['Porenbetonsteine', 'Pal', 2, 12],
      ['Bitumenbahn', 'Rolle', 2, 18],
    ],
    leitungen: [
      'eine nicht verzeichnete Wasserleitung',
      'ein Stromkabel der alten Hofbeleuchtung',
      'eine stillgelegte Gasleitung',
    ],
  },
  'M-2503': {
    taetigkeiten: [
      'Putz abschlagen',
      'Fenster ausbauen',
      'Trockenbau Saal',
      'Estrich ausbessern',
      'Deckenbalken verstärken',
      'Innenputz auftragen',
    ],
    orte: [
      'im großen Saal',
      'im Foyer',
      'im Dachgeschoss',
      'im Kellerflur',
      'im Bühnenbereich',
    ],
    erde: [],
    material: [
      ['Gipskartonplatten', 'm2', 15, 120],
      ['Kalkputz', 'Sack', 10, 60],
      ['Holzfenster', 'St', 1, 6],
      ['Estrichmörtel', 'Sack', 8, 50],
    ],
    leitungen: [
      'eine alte Heizungsleitung in der Wand',
      'eine spannungsführende Leitung hinter dem Putz',
      'ein nicht verzeichnetes Abwasserrohr',
    ],
  },
  'L-2601': {
    taetigkeiten: [
      'Graben ausheben',
      'Verbau einbauen',
      'Rohre verlegen DN 400',
      'Schacht versetzen',
      'Leitungszone verfüllen',
      'Asphalt aufnehmen',
    ],
    orte: [
      'zwischen Schacht 3 und 4',
      'zwischen Schacht 7 und 8',
      'an der Kreuzung Mühlgasse',
      'vor Haus 18',
      'am Anschluss Pumpwerk',
    ],
    erde: ['im Rohrgraben bei Schacht 5', 'in der Startgrube'],
    material: [
      ['Betonrohr DN 400', 'm', 6, 30],
      ['Schachtring', 'St', 1, 6],
      ['Füllsand', 't', 10, 80],
      ['Frostschutzkies', 't', 12, 90],
    ],
    leitungen: [
      'ein Mittelspannungskabel',
      'eine Gashausanschlussleitung',
      'ein Leerrohrbündel',
      'eine alte Wasserleitung aus Grauguss',
    ],
  },
  'L-2602': {
    taetigkeiten: [
      'Planum herstellen',
      'Tragschicht einbauen',
      'Bordsteine setzen',
      'Entwässerungsrinne verlegen',
      'Verdichten und Prüfen',
      'Asphalttragschicht vorbereiten',
    ],
    orte: [
      'an Tor 2',
      'auf der Stellfläche Nord',
      'im Einfahrtsbogen',
      'bei Station 0+120',
      'am Wendeplatz',
    ],
    erde: ['im Auskofferungsbereich Süd', 'bei Station 0+080'],
    material: [
      ['Schottertragschicht 0/45', 't', 30, 220],
      ['Bordsteine', 'm', 12, 90],
      ['Entwässerungsrinne', 'm', 6, 40],
      ['Magerbeton', 'm3', 2, 14],
    ],
    leitungen: [
      'ein Steuerkabel der Krananlage',
      'ein Glasfaserkabel ohne Plan',
      'eine Beleuchtungsleitung',
    ],
  },
  'L-2504': {
    taetigkeiten: [
      'Böschung profilieren',
      'Beckensohle abdichten',
      'Einlaufbauwerk schalen',
      'Drosselschacht versetzen',
      'Wasserbausteine setzen',
      'Zaunfundamente herstellen',
    ],
    orte: [
      'an der Böschung Ost',
      'am Einlaufbauwerk',
      'am Drosselschacht',
      'auf der Beckensohle',
      'am Notüberlauf',
    ],
    erde: ['auf der Beckensohle Mitte', 'am Böschungsfuß West'],
    material: [
      ['Dichtungsbahn', 'm2', 80, 600],
      ['Wasserbausteine', 't', 10, 90],
      ['Beton C25/30', 'm3', 2, 16],
      ['Drainagerohr', 'm', 10, 80],
    ],
    leitungen: [
      'eine alte Drainageleitung',
      'ein Erdkabel zum Pumpenhaus',
      'eine Druckleitung ohne Planeintrag',
    ],
  },
};

const vorkommnisse = [
  (ort: string) =>
    `Begehung mit der Bauherrschaft ${ort}, keine Beanstandungen.`,
  (ort: string) => `Materiallager ${ort} umgeräumt.`,
  (ort: string) =>
    `Sicherheitsunterweisung durchgeführt, Absperrung ${ort} ergänzt.`,
  (ort: string) => `Vermessung hat Höhen ${ort} kontrolliert.`,
  (ort: string) => `Anwohner fragte nach Arbeiten ${ort}, Auskunft gegeben.`,
  (ort: string) => `Kleiner Schaden an der Absperrung ${ort}, sofort behoben.`,
  (ort: string) => `Probewürfel genommen, Arbeiten ${ort} dokumentiert.`,
];

const bemerkungen = [
  (t: string) => `${t}: planmäßig.`,
  (t: string) => `${t} morgen fortsetzen.`,
  (t: string) => `${t} abgeschlossen.`,
  (t: string) => `${t}: gute Zusammenarbeit mit dem Nachunternehmer.`,
  (t: string) => `${t}: Kleinteile nachbestellen.`,
];

const wetterlagen = [
  'sonnig',
  'heiter',
  'bewölkt',
  'bedeckt',
  'leichter Regen',
  'windig',
  'Nebel am Morgen',
];

// --- Behinderungen ---

const uhrzeiten = ['7:30', '8:15', '9:00', '10:20', '11:45', '13:10', '14:00'];

function beschreibung(
  z: Zufall,
  anlass: Anlass,
  p: Profil,
  taetigkeit: string,
) {
  const ort = z.aus(p.orte);
  const uhr = z.aus(uhrzeiten);
  const stoff = z.aus(p.material)[0];
  const leitung = z.aus(p.leitungen);
  const erde = p.erde.length ? z.aus(p.erde) : ort;
  const muster: Record<Anlass, string[]> = {
    starkregen: [
      `Starkregen ab ${uhr} Uhr, Arbeitsbereich ${ort} überflutet, Pumpen nötig.`,
      `Starkregen mit Windböen, „${taetigkeit}“ ${ort} aus Sicherheitsgründen eingestellt.`,
      `Nach Starkregen war der Boden ${ort} aufgeweicht, Geräte konnten nicht fahren.`,
      `Starkregen: Wasser stand ${ort}, Fläche musste erst abgepumpt und gereinigt werden.`,
    ],
    leitungsfund: [
      `Leitungsfund: ${leitung} ${ort} entdeckt, Arbeiten bis zur Klärung gestoppt.`,
      `Um ${uhr} Uhr ${leitung} ${ort} freigelegt, in den Plänen nicht enthalten.`,
      `Unerwartet auf ${leitung} gestoßen (${ort}), Betreiber musste anrücken.`,
      `Leitungsfund bei „${taetigkeit}“: ${leitung}, Sicherung durch Fachfirma abgewartet.`,
    ],
    lieferverzug: [
      `Lieferverzug: ${stoff} kam erst nach ${uhr} Uhr, Kolonne ${ort} ohne Material.`,
      `${stoff} nicht geliefert, „${taetigkeit}“ ${ort} unterbrochen.`,
      `Lieferant meldete Fahrzeugausfall, ${stoff} verspätet, Wartezeit ${ort}.`,
      `Falsche Lieferung (${stoff}), Ersatz erst am Nachmittag, Lieferverzug ${ort}.`,
    ],
    genehmigung: [
      `Fehlende Genehmigung zur Sperrung ${ort}, Beginn verschoben.`,
      `Genehmigung für Arbeiten ${ort} lag um ${uhr} Uhr noch nicht vor.`,
      `„${taetigkeit}“ ${ort} gestoppt, schriftliche Genehmigung der Behörde fehlte.`,
      `Auf die Prüfbehörde gewartet, Genehmigung für „${taetigkeit}“ ${ort} fehlte bis ${uhr} Uhr.`,
    ],
    kampfmittel: [
      `Kampfmittelverdacht ${erde}: Metallteil gefunden, Bereich geräumt.`,
      `Sondierung meldet Anomalie ${erde}, Kampfmittelverdacht, Arbeiten eingestellt.`,
      `Kampfmittelverdacht ${erde} um ${uhr} Uhr, Räumdienst abgewartet, am Ende Schrott.`,
      `Verdächtiger Gegenstand ${erde}, Kampfmittelverdacht, Freigabe durch Fachkräfte nötig.`,
    ],
  };
  return z.aus(muster[anlass]);
}

const behinderungsart = {
  starkregen: 'wetter',
  leitungsfund: 'leitungsfund',
  lieferverzug: 'lieferung',
  genehmigung: 'genehmigung',
  kampfmittel: 'sonstiges',
} as const;

/** Dauer in halben Stunden. */
const dauer: Record<Anlass, [number, number]> = {
  starkregen: [2, 9],
  leitungsfund: [2, 12],
  lieferverzug: [1, 8],
  genehmigung: [2, 14],
  kampfmittel: [4, 14],
};

// --- Berichte ---

function werktage(von: string, bis: string): string[] {
  const tage: string[] = [];
  for (
    let t = Date.parse(`${von}T00:00:00Z`);
    t <= Date.parse(`${bis}T00:00:00Z`);
    t += 86_400_000
  ) {
    const d = new Date(t);
    if (d.getUTCDay() % 6 !== 0) tage.push(d.toISOString().slice(0, 10));
  }
  return tage;
}

function temperatur(z: Zufall, datum: string): number {
  const [min, max] = { '09': [11, 24], '10': [5, 16], '11': [-1, 10] }[
    datum.slice(5, 7)
  ] as [number, number];
  return min + Math.round(z.zahl() * (max - min) * 2) / 2;
}

const KEIN_STARKREGEN = new Set(['M-2503']); // Arbeiten im Gebäude

/**
 * Alle Berichte einer Organisation, tageweise geplant: Jede Person und jedes
 * Gerät ist an einem Tag auf höchstens einer Baustelle, und alle Baustellen
 * eines Ortes haben dasselbe Wetter.
 */
export function demoBerichte(
  org: DemoOrg,
  startwert = STARTWERT,
): DemoBericht[] {
  const z = zufall(
    [...org.name].reduce(
      (h, c) => Math.imul(h, 31) + c.charCodeAt(0),
      startwert,
    ),
  );
  // Zuerst die Arbeitstage je Baustelle, damit die Anzahl genau stimmt.
  const arbeitstage = new Map(
    org.projekte.map((p) => [
      p.id,
      new Set(
        z
          .mischen(werktage(VON, p.endDatum < BIS ? p.endDatum : BIS))
          .slice(0, p.archiviertAm ? JE_ARCHIVIERTER : JE_AKTIVER),
      ),
    ]),
  );

  const berichte: DemoBericht[] = [];
  for (const datum of werktage(VON, BIS)) {
    const baustellen = z.mischen(
      org.projekte.filter((p) => arbeitstage.get(p.id)!.has(datum)),
    );
    const verteilt = <T>(liste: T[], stelle: number) =>
      liste.filter((_, i) => i % baustellen.length === stelle);
    // Deaktivierte nur bis Oktober: Danach nicht mehr im Betrieb.
    const personal = z.mischen(
      org.mitarbeiter.filter((m) => m.aktiv || datum < '2026-11-01'),
    );
    const maschinen = z.mischen(org.geraete);
    const erfasser = z.mischen(org.benutzer.map((_, i) => i).slice(1));
    const starkregen = z.zahl() < 0.1;
    const wetterText = starkregen ? 'Starkregen' : z.aus(wetterlagen);
    const temperaturC = temperatur(z, datum);

    baustellen.forEach((projekt, stelle) => {
      const profil = profile[projekt.nummer];
      if (!profil) throw new Error(`Kein Profil für ${projekt.nummer}`);
      const archiviert = Boolean(projekt.archiviertAm);
      // Feierabend als Zeitanteil der IDs; eine Millisekunde je Zeile erhält
      // die Reihenfolge.
      let ms = Date.parse(`${datum}T15:00:00Z`) + stelle * 1000;
      const neueId = () => z.uuidv7(ms++);
      const id = neueId();

      const taetigkeiten = z.mischen(profil.taetigkeiten);
      const stunden = verteilt(personal, stelle).map((m, i) => ({
        id: neueId(),
        mitarbeiterId: m.id,
        taetigkeit: taetigkeiten[i]!,
        stunden: z.aus([7, 7.5, 8, 8, 8, 8.5, 9]),
        zuschlagArt: z.zahl() < 0.05 ? 'Überstunden' : null,
      }));
      const geraete = verteilt(maschinen, stelle)
        .filter(() => z.zahl() < 0.7)
        .map((g) => ({
          id: neueId(),
          geraetId: g.id,
          stunden: z.ganz(2, 16) / 2,
        }));
      const material = z
        .mischen(profil.material)
        .slice(0, z.ganz(0, 2))
        .map(([bezeichnung, einheit, min, max]) => ({
          id: neueId(),
          bezeichnung,
          menge: z.ganz(min, max),
          einheit,
        }));

      const gewaehlt: Anlass[] = [];
      if (starkregen && !KEIN_STARKREGEN.has(projekt.nummer)) {
        gewaehlt.push('starkregen');
      }
      const wurf = z.zahl();
      const weitere = anlaesse.filter(
        (a) =>
          a !== 'starkregen' && (a !== 'kampfmittel' || profil.erde.length > 0),
      );
      if (wurf < (gewaehlt.length ? 0.1 : 0.2)) gewaehlt.push(z.aus(weitere));
      const behinderungen = gewaehlt.map((anlass) => ({
        id: neueId(),
        art: behinderungsart[anlass],
        ausfallstunden: z.ganz(...dauer[anlass]) / 2,
        // Auch Nachunternehmer, deshalb mehr als eigene Stundenzeilen möglich.
        betroffenePersonen: z.ganz(1, 8),
        beschreibung: beschreibung(z, anlass, profil, taetigkeiten[0]!),
      }));

      berichte.push({
        id,
        // Meist die Mitarbeiter, gelegentlich die Bauleitung (Stelle 0).
        erfasser: z.zahl() < 0.1 ? 0 : erfasser[stelle % erfasser.length]!,
        // Archivierte Baustellen sind abgeschlossen; sonst bleiben einzelne
        // Berichte liegen, vor allem die jüngsten.
        freigegeben:
          archiviert || z.zahl() >= (datum >= '2026-11-24' ? 0.7 : 0.07),
        anlaesse: gewaehlt,
        eingabe: {
          projektId: projekt.id,
          berichtsdatum: datum,
          wetterText,
          temperaturC,
          bemerkung:
            z.zahl() < 0.5 ? z.aus(bemerkungen)(taetigkeiten[0]!) : null,
          vorkommnisse:
            z.zahl() < 0.4 ? z.aus(vorkommnisse)(z.aus(profil.orte)) : null,
          stunden,
          geraete,
          material,
          behinderungen,
          entfernt: [],
        },
      });
    });
  }
  return berichte;
}

// --- Schreiben ---

/**
 * Schreibt fehlende Berichte, jeden in einer Transaktion im Kontext seines
 * Erfassers. Vorhandene bleiben ganz unberührt, auch geänderte Entwürfe.
 * RLS, Statuslogik und Prüfregeln gelten; nicht über die API, weil die zu Recht
 * archivierte Baustellen ablehnt. freigegeben_am ist deshalb der Zeitpunkt des
 * Laufs, nicht das Berichtsdatum.
 */
export async function schreibeDemoBerichte(
  db: Db,
  orgId: string,
  benutzerIds: string[],
  berichte: DemoBericht[],
): Promise<number> {
  let neu = 0;
  for (const { id, erfasser, freigegeben, eingabe } of berichte) {
    const benutzerId = benutzerIds[erfasser]!;
    const angelegt = await withOrg(
      db,
      orgId,
      async (tx) => {
        const { stunden, geraete, material, behinderungen } = eingabe;
        const kopf = {
          projektId: eingabe.projektId,
          berichtsdatum: eingabe.berichtsdatum,
          wetterText: eingabe.wetterText,
          temperaturC: eingabe.temperaturC,
          bemerkung: eingabe.bemerkung,
          vorkommnisse: eingabe.vorkommnisse,
        };
        const eingefuegt = await tx
          .insert(tagesbericht)
          .values({
            ...kopf,
            temperaturC: String(kopf.temperaturC),
            id,
            orgId,
            erfasstVon: benutzerId,
          })
          .onConflictDoNothing()
          .returning({ id: tagesbericht.id });
        if (!eingefuegt.length) return false;

        const zeile = { orgId, tagesberichtId: id };
        for (const s of stunden) {
          await tx
            .insert(berichtStunde)
            .values({ ...s, ...zeile, stunden: String(s.stunden) });
        }
        for (const g of geraete) {
          await tx
            .insert(berichtGeraet)
            .values({ ...g, ...zeile, stunden: String(g.stunden) });
        }
        for (const m of material) {
          await tx
            .insert(berichtMaterial)
            .values({ ...m, ...zeile, menge: String(m.menge) });
        }
        for (const b of behinderungen) {
          await tx.insert(berichtBehinderung).values({
            ...b,
            ...zeile,
            ausfallstunden: String(b.ausfallstunden),
          });
        }
        // Wie beim Anlegen über die API (NF-10).
        const zeilen: Partial<Record<ZeilenArt, object>> = {};
        for (const art of zeilenArten) {
          if (eingabe[art].length) {
            zeilen[art] = {
              hinzugefuegt: eingabe[art],
              geaendert: [],
              entfernt: [],
            };
          }
        }
        const kontext = { orgId, benutzerId };
        await schreibeAudit(tx, kontext, id, 'angelegt', { kopf, zeilen });
        if (freigegeben) {
          await tx
            .update(tagesbericht)
            .set({ status: 'freigegeben' })
            .where(eq(tagesbericht.id, id));
          await schreibeAudit(tx, kontext, id, 'freigegeben', {
            vorher: { status: 'entwurf' },
            nachher: { status: 'freigegeben' },
          });
        }
        return true;
      },
      benutzerId,
    );
    if (angelegt) neu++;
  }
  return neu;
}
