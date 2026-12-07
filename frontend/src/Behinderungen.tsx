import { useEffect, useState, type ReactNode } from 'react';
import {
  achse,
  behinderungArten,
  berichtHash,
  datumMitTag,
  ladeAuswertung,
  ladeFilterwerte,
  leererAuswertungsFilter,
  nurNeueste,
  stundenJeArt,
  zahlDe,
  type Auswertung,
  type AuswertungsFilter,
  type Filterwerte,
} from './bericht-logik';
import {
  beschriftung,
  farbe,
  fehlertext,
  feld,
  hinweiskasten,
  karte,
  knopf,
  verweis,
} from './stil';

// Waagerechte Balken: Die Beschriftung passt auch auf schmale Bildschirme.
// Die Grafik skaliert über viewBox auf die verfügbare Breite.
const BREITE = 340;
const LINKS = 104; // Platz für die Namen der Arten
const RECHTS = 44; // Platz für den Wert hinter dem längsten Balken
const ZEILE = 34;
const OBEN = 24;

/**
 * Ausfallstunden je Art. Eine Farbe für alle Balken: Die Bedeutung steckt in
 * Beschriftung und Länge, nicht in Farben.
 */
export function Diagramm({ jeArt }: { jeArt: Auswertung['summen']['jeArt'] }) {
  const werte = stundenJeArt(jeArt);
  const { bis, schritt } = achse(Math.max(...werte.map((w) => w.stunden)));
  const flaeche = BREITE - LINKS - RECHTS;
  const x = (stunden: number) => LINKS + (stunden / bis) * flaeche;
  const unten = OBEN + werte.length * ZEILE;
  const striche = Array.from(
    { length: Math.round(bis / schritt) + 1 },
    (_, i) => i * schritt,
  );
  const beschreibung = `Ausfallstunden je Art: ${werte
    .map((w) => `${behinderungArten[w.art]} ${zahlDe(w.stunden)} Stunden`)
    .join(', ')}`;

  return (
    <svg
      viewBox={`0 0 ${BREITE} ${unten + 44}`}
      width="100%"
      role="img"
      aria-label={beschreibung}
      style={{ maxWidth: 560, display: 'block', fontSize: 13 }}
    >
      <title>{beschreibung}</title>
      <text x={LINKS - 8} y={14} textAnchor="end" fontWeight="bold">
        Art
      </text>
      {striche.map((s) => (
        <g key={s}>
          <line
            x1={x(s)}
            x2={x(s)}
            y1={OBEN}
            y2={unten + 4}
            stroke={farbe.rand}
            strokeDasharray={s === 0 ? undefined : '2 3'}
          />
          <text x={x(s)} y={unten + 18} textAnchor="middle">
            {zahlDe(s)}
          </text>
        </g>
      ))}
      {werte.map((w, i) => {
        const y = OBEN + i * ZEILE;
        return (
          <g key={w.art}>
            <text x={LINKS - 8} y={y + ZEILE / 2 + 4} textAnchor="end">
              {behinderungArten[w.art]}
            </text>
            <rect
              x={LINKS}
              y={y + 6}
              width={x(w.stunden) - LINKS}
              height={ZEILE - 12}
              fill={farbe.akzent}
            />
            <text x={x(w.stunden) + 4} y={y + ZEILE / 2 + 4}>
              {zahlDe(w.stunden)} h
            </text>
          </g>
        );
      })}
      <text
        x={LINKS + flaeche / 2}
        y={unten + 38}
        textAnchor="middle"
        fontWeight="bold"
      >
        Ausfallstunden (h)
      </text>
    </svg>
  );
}

const zelle = { padding: '4px 6px', textAlign: 'right' } as const;

/** Beschrifteter Wert in einer Zeile, wie in der Berichtsansicht. */
function Wert({ name, children }: { name: string; children: ReactNode }) {
  return (
    <span style={{ display: 'block' }}>
      <span style={beschriftung}>{name}: </span>
      {children}
    </span>
  );
}

export function Ergebnis({ auswertung: a }: { auswertung: Auswertung }) {
  const { gesamt, jeArt } = a.summen;
  if (gesamt.anzahl === 0) {
    return (
      <p style={hinweiskasten}>
        Für diese Auswahl gibt es keine Behinderungen in freigegebenen
        Berichten. Ändern Sie die Filter oder setzen Sie sie zurück.
      </p>
    );
  }
  return (
    <>
      <h3>Summen</h3>
      <div style={karte}>
        <Wert name="Behinderungen">{gesamt.anzahl}</Wert>
        <Wert name="Ausfallstunden">{zahlDe(gesamt.ausfallstunden)} h</Wert>
        <Wert name="Personenstunden (Dauer × Personen)">
          {zahlDe(gesamt.personenstunden)} h
        </Wert>
      </div>
      <h3>Ausfallstunden je Art</h3>
      <div style={karte}>
        <Diagramm jeArt={jeArt} />
      </div>
      <table
        style={{
          ...karte,
          width: '100%',
          borderCollapse: 'collapse',
          fontSize: '0.9rem',
        }}
      >
        <caption style={{ textAlign: 'left', fontWeight: 'bold' }}>
          Summen je Art
        </caption>
        <thead>
          <tr>
            <th style={{ ...zelle, textAlign: 'left' }}>Art</th>
            <th style={zelle}>Anzahl</th>
            <th style={zelle}>Ausfall-std.</th>
            <th style={zelle}>Personen-std.</th>
          </tr>
        </thead>
        <tbody>
          {jeArt.map((s) => (
            <tr key={s.art} style={{ borderTop: `1px solid ${farbe.rand}` }}>
              <td style={{ ...zelle, textAlign: 'left' }}>
                {behinderungArten[s.art]}
              </td>
              <td style={zelle}>{s.anzahl}</td>
              <td style={zelle}>{zahlDe(s.ausfallstunden)}</td>
              <td style={zelle}>{zahlDe(s.personenstunden)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Einzelne Behinderungen</h3>
      {/* Gestapelt statt sieben Spalten: passt ohne seitliches Scrollen. */}
      <ol style={{ listStyle: 'none', padding: 0 }}>
        {a.zeilen.map((z) => (
          <li key={z.id} style={{ margin: '8px 0' }}>
            <a
              href={berichtHash(z.berichtId)}
              style={{ ...verweis, color: farbe.text }}
            >
              <strong style={{ color: farbe.akzent, display: 'block' }}>
                {datumMitTag(z.berichtsdatum)} · {behinderungArten[z.art]}
              </strong>
              <Wert name="Baustelle">
                {z.projekt.nummer} {z.projekt.name}
                {z.projekt.archiviert && ' (archiviert)'}
              </Wert>
              <Wert name="Dauer">
                {zahlDe(z.ausfallstunden)} h × {z.betroffenePersonen} Personen ={' '}
                {zahlDe(z.personenstunden)} Personenstunden
              </Wert>
              <Wert name="Beschreibung">{z.beschreibung}</Wert>
              <span
                style={{
                  display: 'block',
                  color: farbe.akzent,
                  textDecoration: 'underline',
                }}
              >
                Zum Bericht
              </span>
            </a>
          </li>
        ))}
      </ol>
    </>
  );
}

export function AuswertungsFilterFelder({
  filter,
  werte,
  onFilter,
}: {
  filter: AuswertungsFilter;
  werte: Filterwerte;
  onFilter: (f: AuswertungsFilter) => void;
}) {
  const setze = (neu: Partial<AuswertungsFilter>) =>
    onFilter({ ...filter, ...neu });
  return (
    <div style={karte}>
      <p>
        <label>
          Baustelle
          <br />
          <select
            style={feld}
            value={filter.projektId}
            onChange={(e) => setze({ projektId: e.target.value })}
          >
            <option value="">Alle</option>
            {werte.projekte.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nummer} {p.name}
                {p.archiviert && ' (archiviert)'}
              </option>
            ))}
          </select>
        </label>
      </p>
      <p>
        <label>
          Von
          <br />
          <input
            type="date"
            style={feld}
            value={filter.von}
            onChange={(e) => setze({ von: e.target.value })}
          />
        </label>
      </p>
      <p>
        <label>
          Bis
          <br />
          <input
            type="date"
            style={feld}
            value={filter.bis}
            onChange={(e) => setze({ bis: e.target.value })}
          />
        </label>
      </p>
      <p>
        <label>
          Art
          <br />
          <select
            style={feld}
            value={filter.art}
            onChange={(e) => setze({ art: e.target.value })}
          >
            <option value="">Alle</option>
            {Object.entries(behinderungArten).map(([wert, name]) => (
              <option key={wert} value={wert}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </p>
      <button
        type="button"
        style={knopf}
        onClick={() => onFilter(leererAuswertungsFilter)}
      >
        Filter zurücksetzen
      </button>
    </div>
  );
}

const keineWerte: Filterwerte = { projekte: [], mitarbeiter: [] };

export function Behinderungen({
  filter,
  onFilter,
}: {
  filter: AuswertungsFilter;
  onFilter: (f: AuswertungsFilter) => void;
}) {
  const [werte, setWerte] = useState(keineWerte);
  const [auswertung, setAuswertung] = useState<Auswertung | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laedt, setLaedt] = useState(true);
  const [neueste] = useState(nurNeueste);

  async function laden() {
    setLaedt(true);
    setFehler(null);
    const r = await neueste(ladeAuswertung(filter));
    if (!r) return;
    setLaedt(false);
    // Keine alte Auswertung zu einem neuen Filter zeigen.
    setAuswertung(r.ok ? r.daten : null);
    if (!r.ok) setFehler(r.fehler);
  }

  useEffect(() => {
    void laden();
  }, [filter]);

  useEffect(() => {
    let aktiv = true;
    void ladeFilterwerte().then((r) => {
      if (aktiv && r.ok) setWerte(r.daten);
    });
    return () => {
      aktiv = false;
    };
  }, []);

  return (
    <section>
      <h2>Behinderungsübersicht</h2>
      <p>
        Gezählt werden Behinderungen aus freigegebenen Berichten. Jede Zeile
        führt zum Bericht, in dem sie erfasst ist.
      </p>
      {auswertung?.nurEigene && (
        <p role="note" style={hinweiskasten}>
          Die Summen enthalten nur Ihre eigenen freigegebenen Berichte.
        </p>
      )}
      <AuswertungsFilterFelder
        filter={filter}
        werte={werte}
        onFilter={onFilter}
      />
      {laedt && <p role="status">Lade …</p>}
      {fehler && (
        <>
          <p role="alert" style={fehlertext}>
            {fehler}
          </p>
          <button type="button" style={knopf} onClick={() => void laden()}>
            Erneut laden
          </button>
        </>
      )}
      {auswertung && !laedt && <Ergebnis auswertung={auswertung} />}
    </section>
  );
}
