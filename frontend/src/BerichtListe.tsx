import { useEffect, useState } from 'react';
import {
  behinderungenDe,
  berichtHash,
  datumMitTag,
  ladeFilterwerte,
  ladeListe,
  leererFilter,
  nurNeueste,
  statusNamen,
  stundenDe,
  type Filter,
  type Filterwerte,
  type ListenEintrag,
} from './bericht-logik';
import {
  beschriftung,
  farbe,
  feld,
  fehlertext,
  hinweiskasten,
  knopf,
  reihe,
  verweis,
} from './stil';

export function FilterFelder({
  filter,
  werte,
  onFilter,
}: {
  filter: Filter;
  werte: Filterwerte;
  onFilter: (filter: Filter) => void;
}) {
  const setze = (neu: Partial<Filter>) => onFilter({ ...filter, ...neu });
  const anzahl = Object.values(filter).filter(Boolean).length;
  return (
    <details>
      <summary
        style={{
          ...feld,
          padding: 12,
          cursor: 'pointer',
          display: 'list-item',
        }}
      >
        Filter{anzahl > 0 && ` (${anzahl} aktiv)`}
      </summary>
      <p>
        <label>
          Projekt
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
          Mitarbeiter in den Stundenzeilen
          <br />
          <select
            style={feld}
            value={filter.mitarbeiterId}
            onChange={(e) => setze({ mitarbeiterId: e.target.value })}
          >
            <option value="">Alle</option>
            {werte.mitarbeiter.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {!m.aktiv && ' (deaktiviert)'}
              </option>
            ))}
          </select>
        </label>
      </p>
      <p>
        <label>
          Status
          <br />
          <select
            style={feld}
            value={filter.status}
            onChange={(e) => setze({ status: e.target.value })}
          >
            <option value="">Alle</option>
            {Object.entries(statusNamen).map(([wert, name]) => (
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
        onClick={() => onFilter(leererFilter)}
      >
        Filter zurücksetzen
      </button>
    </details>
  );
}

/** Status als Wort, nicht nur als Farbe. */
export function StatusMarke({ status }: { status: ListenEintrag['status'] }) {
  const entwurf = status === 'entwurf';
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '0 8px',
        borderRadius: 4,
        border: `1px solid ${entwurf ? farbe.rand : farbe.erfolg}`,
        background: entwurf ? farbe.hinweis : farbe.flaeche,
        color: entwurf ? farbe.text : farbe.erfolg,
        fontWeight: 'bold',
      }}
    >
      {statusNamen[status]}
    </span>
  );
}

export function Eintraege({ berichte }: { berichte: ListenEintrag[] }) {
  return (
    <ul style={{ listStyle: 'none', padding: 0 }}>
      {berichte.map((b) => (
        <li key={b.id} style={{ margin: '8px 0' }}>
          <a href={berichtHash(b.id)} style={{ ...verweis, color: farbe.text }}>
            <span style={{ ...reihe, justifyContent: 'space-between' }}>
              <strong style={{ color: farbe.akzent }}>
                {datumMitTag(b.berichtsdatum)}
              </strong>
              <StatusMarke status={b.status} />
            </span>
            <span style={{ display: 'block' }}>
              <span style={beschriftung}>Baustelle: </span>
              {b.projekt.nummer} {b.projekt.name}
              {b.projekt.archiviert && ' (archiviert)'}
            </span>
            <span style={{ display: 'block' }}>
              <span style={beschriftung}>Erfasst von: </span>
              {b.eigener ? 'Ihnen' : b.erfasstVon}
            </span>
            <span style={{ display: 'block' }}>
              <span style={beschriftung}>Stunden: </span>
              {stundenDe(b.stundenSumme)}
              <span style={beschriftung}> · Behinderungen: </span>
              {behinderungenDe(b.behinderungen)}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Erklärt bei 0 Treffern, was zu tun ist. */
export function LeereListe({ gefiltert }: { gefiltert: boolean }) {
  return (
    <p style={hinweiskasten}>
      {gefiltert
        ? 'Keine Berichte passen zu diesen Filtern. Ändern Sie die Filter oder setzen Sie sie zurück.'
        : 'Noch keine Berichte. Über „Neuer Bericht“ legen Sie den ersten an.'}
    </p>
  );
}

const keineWerte: Filterwerte = { projekte: [], mitarbeiter: [] };

export function BerichtListe({
  filter,
  onFilter,
}: {
  filter: Filter;
  onFilter: (filter: Filter) => void;
}) {
  const [werte, setWerte] = useState(keineWerte);
  const [berichte, setBerichte] = useState<ListenEintrag[]>([]);
  const [weiter, setWeiter] = useState<string | null>(null);
  const [laedt, setLaedt] = useState(true);
  const [fehler, setFehler] = useState<string | null>(null);
  const [neueste] = useState(nurNeueste);

  async function laden(nach: string | null) {
    setLaedt(true);
    setFehler(null);
    const r = await neueste(ladeListe(filter, nach));
    if (!r) return;
    setLaedt(false);
    if (!r.ok) {
      // Keine alte Liste zu einem neuen Filter zeigen.
      if (!nach) {
        setBerichte([]);
        setWeiter(null);
      }
      setFehler(r.fehler);
      return;
    }
    setBerichte((alt) =>
      nach ? [...alt, ...r.daten.berichte] : r.daten.berichte,
    );
    setWeiter(r.daten.weiter);
  }

  useEffect(() => {
    void laden(null);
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
    <>
      <FilterFelder filter={filter} werte={werte} onFilter={onFilter} />
      <Eintraege berichte={berichte} />
      {laedt && <p role="status">Lade …</p>}
      {fehler && (
        <>
          <p role="alert" style={fehlertext}>
            {fehler}
          </p>
          <button
            type="button"
            style={knopf}
            onClick={() => void laden(berichte.length ? weiter : null)}
          >
            Erneut laden
          </button>
        </>
      )}
      {!laedt && !fehler && berichte.length === 0 && (
        <LeereListe gefiltert={Object.values(filter).some(Boolean)} />
      )}
      {!laedt && !fehler && weiter && (
        <button type="button" style={knopf} onClick={() => void laden(weiter)}>
          Weitere laden
        </button>
      )}
    </>
  );
}
