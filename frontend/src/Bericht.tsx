import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Behinderungen } from './Behinderungen';
import { BerichtListe } from './BerichtListe';
import {
  beschriftung,
  farbe,
  feld,
  fehlertext,
  hinweiskasten,
  karte,
  knopf,
  reihe,
  verweis,
} from './stil';
import {
  AUSWERTUNG_HASH,
  ausBericht,
  behinderungArten,
  berichtHash,
  datumMitTag,
  ladeAuswahl,
  ladeBericht,
  leeresFormular,
  leererAuswertungsFilter,
  leererFilter,
  mitAenderung,
  mitBehinderung,
  mitGeraet,
  mitMaterial,
  mitStunde,
  ohneZeile,
  speichere,
  NEU_HASH,
  nurNeueste,
  speichereUndGibFrei,
  statusNamen,
  stundenDe,
  zielAusHash,
  type Auswahl,
  type BehinderungArt,
  type Bericht,
  type AuswertungsFilter,
  type Ergebnis,
  type Filter,
  type Formular,
} from './bericht-logik';

function Feld({ name, children }: { name: string; children: ReactNode }) {
  return (
    <p>
      <label>
        {name}
        <br />
        {children}
      </label>
    </p>
  );
}

function Textfeld({
  name,
  wert,
  onWert,
  dezimal = false,
  ganzzahl = false,
}: {
  name: string;
  wert: string;
  onWert: (wert: string) => void;
  dezimal?: boolean;
  ganzzahl?: boolean;
}) {
  return (
    <Feld name={name}>
      <input
        type="text"
        inputMode={ganzzahl ? 'numeric' : dezimal ? 'decimal' : 'text'}
        autoComplete="off"
        style={feld}
        value={wert}
        onChange={(e) => onWert(e.target.value)}
      />
    </Feld>
  );
}

function Mehrzeilig({
  name,
  wert,
  onWert,
}: {
  name: string;
  wert: string;
  onWert: (wert: string) => void;
}) {
  return (
    <Feld name={name}>
      <textarea
        rows={3}
        style={feld}
        value={wert}
        onChange={(e) => onWert(e.target.value)}
      />
    </Feld>
  );
}

function Entfernen({ was, onClick }: { was: string; onClick: () => void }) {
  return (
    <button
      type="button"
      style={knopf}
      aria-label={`${was} entfernen`}
      onClick={onClick}
    >
      Entfernen
    </button>
  );
}

const nichtWaehlbar = <strong> (nicht mehr wählbar)</strong>;

/** Nur Anzeige und Eingabe; gesendet wird in BerichtBereich. */
export function BerichtFormular({
  formular: f,
  auswahl,
  onChange,
}: {
  formular: Formular;
  auswahl: Auswahl;
  onChange: (f: Formular) => void;
}) {
  const setze = (werte: Partial<Formular>) => onChange({ ...f, ...werte });

  return (
    <>
      <Feld name="Projekt (Pflichtfeld)">
        <select
          style={feld}
          value={f.projektId}
          onChange={(e) => setze({ projektId: e.target.value })}
        >
          <option value="">Bitte wählen</option>
          {f.altesProjekt && (
            <option value={f.altesProjekt.id}>
              {f.altesProjekt.name} (nicht mehr wählbar)
            </option>
          )}
          {auswahl.projekte.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nummer} {p.name}
            </option>
          ))}
        </select>
      </Feld>
      <Feld name="Datum (Pflichtfeld)">
        <input
          type="date"
          style={feld}
          value={f.berichtsdatum}
          onChange={(e) => setze({ berichtsdatum: e.target.value })}
        />
      </Feld>
      <Textfeld
        name="Wetter"
        wert={f.wetterText}
        onWert={(wetterText) => setze({ wetterText })}
      />
      <Textfeld
        name="Temperatur in °C"
        // Kein Dezimal-Tastenfeld: Dort fehlt auf manchen Geräten das Minus.
        wert={f.temperaturC}
        onWert={(temperaturC) => setze({ temperaturC })}
      />

      <h3>Stunden</h3>
      {f.stunden.map((z, i) => (
        <div key={z.id} style={karte}>
          <strong>
            {i + 1}. {z.name}
          </strong>
          {!z.waehlbar && nichtWaehlbar}
          <Textfeld
            name="Tätigkeit"
            wert={z.taetigkeit}
            onWert={(taetigkeit) =>
              onChange(mitAenderung(f, 'stunden', z.id, { taetigkeit }))
            }
          />
          <Textfeld
            name="Stunden"
            dezimal
            wert={z.stunden}
            onWert={(stunden) =>
              onChange(mitAenderung(f, 'stunden', z.id, { stunden }))
            }
          />
          <Textfeld
            name="Zuschlag (freiwillig)"
            wert={z.zuschlagArt}
            onWert={(zuschlagArt) =>
              onChange(mitAenderung(f, 'stunden', z.id, { zuschlagArt }))
            }
          />
          <Entfernen
            was={`Stundenzeile ${i + 1}`}
            onClick={() => onChange(ohneZeile(f, 'stunden', z.id))}
          />
        </div>
      ))}
      <p>Zeile hinzufügen für:</p>
      <div style={reihe}>
        {auswahl.mitarbeiter.map((m) => (
          <button
            key={m.id}
            type="button"
            style={knopf}
            onClick={() => onChange(mitStunde(f, m))}
          >
            + {m.name}
          </button>
        ))}
      </div>

      <h3>Geräte</h3>
      {f.geraete.map((z, i) => (
        <div key={z.id} style={karte}>
          <strong>
            {i + 1}. {z.name}
          </strong>
          {!z.waehlbar && nichtWaehlbar}
          <Textfeld
            name="Stunden"
            dezimal
            wert={z.stunden}
            onWert={(stunden) =>
              onChange(mitAenderung(f, 'geraete', z.id, { stunden }))
            }
          />
          <Entfernen
            was={`Gerätezeile ${i + 1}`}
            onClick={() => onChange(ohneZeile(f, 'geraete', z.id))}
          />
        </div>
      ))}
      <div style={reihe}>
        {auswahl.geraete.map((g) => (
          <button
            key={g.id}
            type="button"
            style={knopf}
            onClick={() => onChange(mitGeraet(f, g))}
          >
            + {g.bezeichnung}
          </button>
        ))}
      </div>

      <h3>Material</h3>
      {f.material.map((z, i) => (
        <div key={z.id} style={karte}>
          <strong>{i + 1}. Material</strong>
          <Textfeld
            name="Bezeichnung"
            wert={z.bezeichnung}
            onWert={(bezeichnung) =>
              onChange(mitAenderung(f, 'material', z.id, { bezeichnung }))
            }
          />
          <Textfeld
            name="Menge"
            dezimal
            wert={z.menge}
            onWert={(menge) =>
              onChange(mitAenderung(f, 'material', z.id, { menge }))
            }
          />
          <Textfeld
            name="Einheit"
            wert={z.einheit}
            onWert={(einheit) =>
              onChange(mitAenderung(f, 'material', z.id, { einheit }))
            }
          />
          <Entfernen
            was={`Materialzeile ${i + 1}`}
            onClick={() => onChange(ohneZeile(f, 'material', z.id))}
          />
        </div>
      ))}
      <button
        type="button"
        style={knopf}
        onClick={() => onChange(mitMaterial(f))}
      >
        Material hinzufügen
      </button>

      <h3>Bemerkung und Vorkommnisse</h3>
      <Mehrzeilig
        name="Bemerkung"
        wert={f.bemerkung}
        onWert={(bemerkung) => setze({ bemerkung })}
      />
      <Mehrzeilig
        name="Vorkommnisse (ohne Behinderungen)"
        wert={f.vorkommnisse}
        onWert={(vorkommnisse) => setze({ vorkommnisse })}
      />

      {f.behinderungen.map((z, i) => (
        <div key={z.id} style={karte}>
          <strong>Behinderung {i + 1}</strong>
          <div
            role="group"
            aria-label={`Art der Behinderung ${i + 1}`}
            style={{ ...reihe, marginTop: 8 }}
          >
            {(Object.keys(behinderungArten) as BehinderungArt[]).map((art) => (
              <button
                key={art}
                type="button"
                aria-pressed={z.art === art}
                style={{
                  ...knopf,
                  border: '2px solid #1a4f8b',
                  borderRadius: 8,
                  background: z.art === art ? '#1a4f8b' : '#ffffff',
                  color: z.art === art ? '#ffffff' : '#1a4f8b',
                }}
                onClick={() =>
                  onChange(mitAenderung(f, 'behinderungen', z.id, { art }))
                }
              >
                {behinderungArten[art]}
              </button>
            ))}
          </div>
          <Textfeld
            name="Dauer der Unterbrechung in Stunden"
            dezimal
            wert={z.ausfallstunden}
            onWert={(ausfallstunden) =>
              onChange(
                mitAenderung(f, 'behinderungen', z.id, { ausfallstunden }),
              )
            }
          />
          <Textfeld
            name="Anzahl betroffener Personen"
            ganzzahl
            wert={z.betroffenePersonen}
            onWert={(betroffenePersonen) =>
              onChange(
                mitAenderung(f, 'behinderungen', z.id, { betroffenePersonen }),
              )
            }
          />
          <Textfeld
            name="Kurze Beschreibung"
            wert={z.beschreibung}
            onWert={(beschreibung) =>
              onChange(mitAenderung(f, 'behinderungen', z.id, { beschreibung }))
            }
          />
          <Entfernen
            was={`Behinderung ${i + 1}`}
            onClick={() => onChange(ohneZeile(f, 'behinderungen', z.id))}
          />
        </div>
      ))}
      <button
        type="button"
        style={knopf}
        onClick={() => onChange(mitBehinderung(f))}
      >
        Behinderung hinzufügen
      </button>
    </>
  );
}

const de = (n: number) => n.toLocaleString('de-DE');

/** Beschrifteter Wert. Fehlt er, steht dort „nicht angegeben“. */
function Wert({ name, children }: { name: string; children: ReactNode }) {
  const leer = children === null || children === undefined || children === '';
  return (
    <div>
      <span style={beschriftung}>{name}: </span>
      {leer ? <span style={beschriftung}>nicht angegeben</span> : children}
    </div>
  );
}

/** Abschnitt mit Überschrift; ohne Inhalt steht dort „Nichts erfasst“. */
function Abschnitt({
  titel,
  anzahl,
  children,
}: {
  titel: string;
  anzahl: number;
  children: ReactNode;
}) {
  return (
    <section>
      <h3>{titel}</h3>
      {anzahl === 0 ? <p style={beschriftung}>Nichts erfasst</p> : children}
    </section>
  );
}

const zeitDe = (iso: string) =>
  new Date(iso).toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/** Warum der Bericht nur zu lesen ist. */
function LeseHinweis({ bericht: b }: { bericht: Bericht }) {
  if (b.status === 'freigegeben') {
    return (
      <p style={hinweiskasten}>
        Freigegeben
        {b.freigegebenAm && ` am ${zeitDe(b.freigegebenAm)} Uhr`}. Der Bericht
        ist nicht mehr änderbar.
      </p>
    );
  }
  if (b.status === 'entwurf' && !b.eigener) {
    return (
      <p style={hinweiskasten}>
        Entwurf von {b.erfasstVon}. Nur {b.erfasstVon} kann ihn bearbeiten und
        freigeben.
      </p>
    );
  }
  if (b.status === 'storniert') {
    return (
      <p style={hinweiskasten}>Storniert. Der Bericht zählt nicht mehr.</p>
    );
  }
  return null;
}

export function BerichtLesen({ bericht: b }: { bericht: Bericht }) {
  const summe = b.stunden.reduce((s, z) => s + z.stunden, 0);
  return (
    <article>
      <LeseHinweis bericht={b} />
      <div style={karte}>
        <Wert name="Datum">{datumMitTag(b.berichtsdatum)}</Wert>
        <Wert name="Baustelle">
          {b.projekt.nummer} {b.projekt.name}
          {!b.projekt.waehlbar && ' (archiviert)'}
        </Wert>
        <Wert name="Erfasst von">{b.eigener ? 'Ihnen' : b.erfasstVon}</Wert>
        <Wert name="Status">{statusNamen[b.status]}</Wert>
        <Wert name="Wetter">{b.wetterText}</Wert>
        <Wert name="Temperatur">
          {b.temperaturC === null ? null : `${de(b.temperaturC)} °C`}
        </Wert>
      </div>

      <Abschnitt titel="Stunden" anzahl={b.stunden.length}>
        <p>
          <strong>Summe: {stundenDe(summe)}</strong>
        </p>
        {b.stunden.map((z) => (
          <div key={z.id} style={karte}>
            <Wert name="Mitarbeiter">
              {z.mitarbeiterName}
              {!z.waehlbar && ' (nicht mehr aktiv)'}
            </Wert>
            <Wert name="Tätigkeit">{z.taetigkeit}</Wert>
            <Wert name="Stunden">{stundenDe(z.stunden)}</Wert>
            <Wert name="Zuschlag">{z.zuschlagArt ?? 'keiner'}</Wert>
          </div>
        ))}
      </Abschnitt>

      <Abschnitt titel="Geräte" anzahl={b.geraete.length}>
        {b.geraete.map((z) => (
          <div key={z.id} style={karte}>
            <Wert name="Gerät">
              {z.geraetName}
              {!z.waehlbar && ' (nicht mehr aktiv)'}
            </Wert>
            <Wert name="Einsatz">{stundenDe(z.stunden)}</Wert>
          </div>
        ))}
      </Abschnitt>

      <Abschnitt titel="Material" anzahl={b.material.length}>
        {b.material.map((z) => (
          <div key={z.id} style={karte}>
            <Wert name="Bezeichnung">{z.bezeichnung}</Wert>
            <Wert name="Menge">{de(z.menge)}</Wert>
            <Wert name="Einheit">{z.einheit}</Wert>
          </div>
        ))}
      </Abschnitt>

      <Abschnitt titel="Bemerkung" anzahl={b.bemerkung ? 1 : 0}>
        <p style={{ whiteSpace: 'pre-wrap' }}>{b.bemerkung}</p>
      </Abschnitt>

      <Abschnitt titel="Vorkommnisse" anzahl={b.vorkommnisse ? 1 : 0}>
        <p style={{ whiteSpace: 'pre-wrap' }}>{b.vorkommnisse}</p>
      </Abschnitt>

      <Abschnitt titel="Behinderungen" anzahl={b.behinderungen.length}>
        {b.behinderungen.map((z) => (
          <div key={z.id} style={karte}>
            <Wert name="Art">{behinderungArten[z.art]}</Wert>
            <Wert name="Dauer der Unterbrechung">
              {stundenDe(z.ausfallstunden)}
            </Wert>
            <Wert name="Betroffene Personen">{z.betroffenePersonen}</Wert>
            <Wert name="Beschreibung">{z.beschreibung}</Wert>
          </div>
        ))}
      </Abschnitt>
    </article>
  );
}

/** Rückfrage auf der Seite, bewusst ohne vorgewählte Antwort. */
export function FreigabeFrage({
  onJa,
  onNein,
}: {
  onJa: () => void;
  onNein: () => void;
}) {
  return (
    <div role="group" aria-label="Freigabe bestätigen" style={karte}>
      <p>
        <strong>Bericht freigeben?</strong> Danach kann ihn niemand mehr ändern.
      </p>
      <div style={reihe}>
        <button type="button" style={knopf} onClick={onJa}>
          Ja, freigeben
        </button>
        <button type="button" style={knopf} onClick={onNein}>
          Abbrechen
        </button>
      </div>
    </div>
  );
}

const VERWERFEN = 'Nicht gespeicherte Eingaben verwerfen?';

export function BerichtBereich({
  onUngespeichert,
  onAbmelden,
}: {
  onAbmelden: () => void;
  /** Meldet, ob Eingaben verloren gehen könnten (z. B. beim Abmelden). */
  onUngespeichert: (ungespeichert: boolean) => void;
}) {
  const [auswahl, setAuswahl] = useState<Auswahl | null>(null);
  const [formular, setFormular] = useState<Formular | null>(null);
  const [gelesen, setGelesen] = useState<Bericht | null>(null);
  const [geaendert, setGeaendert] = useState(false);
  const [sendet, setSendet] = useState(false);
  const [fragt, setFragt] = useState(false);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [gesperrt, setGesperrt] = useState(false);
  // Noch nie gespeichert: Der Server kennt die ID nicht.
  const [neu, setNeu] = useState(false);
  const [laedt, setLaedt] = useState(false);
  // Hier statt in der Liste, damit Filter das Öffnen eines Berichts überstehen.
  const [filter, setFilter] = useState<Filter>(leererFilter);
  const [auswertungsFilter, setAuswertungsFilter] = useState<AuswertungsFilter>(
    leererAuswertungsFilter,
  );
  // Behinderungsübersicht statt Berichtsliste.
  const [auswertung, setAuswertung] = useState(false);
  const [neueste] = useState(nurNeueste);

  useEffect(() => {
    onUngespeichert(geaendert);
    if (!geaendert) return;
    const warnen = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warnen);
    return () => window.removeEventListener('beforeunload', warnen);
  }, [geaendert, onUngespeichert]);

  // Die Adresse bestimmt, was zu sehen ist: Liste, neuer Bericht, Bericht.
  const folge = useRef(() => {});
  useEffect(() => {
    folge.current = adresseFolgen;
  });
  useEffect(() => {
    const beiWechsel = () => folge.current();
    beiWechsel();
    window.addEventListener('hashchange', beiWechsel);
    return () => window.removeEventListener('hashchange', beiWechsel);
  }, []);

  /** Adresse zu dem, was gerade zu sehen ist. */
  function gezeigteAdresse(): string {
    const id = gelesen?.id ?? formular?.id;
    if (!id) return auswertung ? AUSWERTUNG_HASH : window.location.pathname;
    return neu ? NEU_HASH : berichtHash(id);
  }

  function adresseFolgen() {
    const ziel = zielAusHash(window.location.hash);
    if (!ziel) return;
    const offen = gelesen?.id ?? formular?.id;
    if (ziel.art === 'bericht' ? ziel.id === offen && !neu : false) return;
    if (ziel.art === 'neu' && neu) return;
    if (ziel.art === 'auswertung' && auswertung && !offen) return;
    // Beim Senden bleiben, sonst landete die Antwort in der falschen Ansicht.
    if (sendet || (geaendert && !window.confirm(VERWERFEN))) {
      window.history.pushState(null, '', gezeigteAdresse());
      return;
    }
    if (ziel.art === 'bericht') void oeffnen(ziel.id);
    else if (ziel.art === 'neu') void beginnen();
    else zurListe(ziel.art === 'auswertung');
  }

  function zeigen(bericht: Bericht) {
    const entwurf = bericht.status === 'entwurf' && bericht.eigener;
    setFormular(entwurf ? ausBericht(bericht) : null);
    setGelesen(entwurf ? null : bericht);
    setNeu(false);
    setFragt(false);
    setGeaendert(false);
    setGesperrt(false);
    window.history.replaceState(null, '', berichtHash(bericht.id));
  }

  async function oeffnen(id: string) {
    setLaedt(true);
    setFehler(null);
    setMeldung(null);
    const antwort = await neueste(
      Promise.all([ladeAuswahl(), ladeBericht(id)]),
    );
    if (!antwort) return;
    setLaedt(false);
    const [a, b] = antwort;
    if (b.ok && a.ok) {
      setAuswahl(a.daten);
      zeigen(b.daten);
      return;
    }
    setFehler(!b.ok ? b.fehler : !a.ok ? a.fehler : null);
    // Zurück auf das Gezeigte, damit derselbe Eintrag erneut antippbar ist.
    window.history.replaceState(null, '', gezeigteAdresse());
  }

  async function beginnen() {
    setLaedt(true);
    setFehler(null);
    setMeldung(null);
    const a = await neueste(ladeAuswahl());
    if (!a) return;
    setLaedt(false);
    if (!a.ok) {
      setFehler(a.fehler);
      window.history.replaceState(null, '', gezeigteAdresse());
      return;
    }
    setAuswahl(a.daten);
    setGelesen(null);
    setFragt(false);
    setGeaendert(false);
    setGesperrt(false);
    setNeu(true);
    setFormular(leeresFormular());
  }

  function zurListe(zurAuswertung = false) {
    setAuswertung(zurAuswertung);
    // Eine noch laufende Antwort zum Öffnen verfällt.
    void neueste(Promise.resolve());
    setLaedt(false);
    setFormular(null);
    setGelesen(null);
    setNeu(false);
    setGeaendert(false);
    setGesperrt(false);
    setFragt(false);
    setFehler(null);
    setMeldung(null);
  }

  function schliessen() {
    if (geaendert && !window.confirm(VERWERFEN)) return;
    window.history.pushState(
      null,
      '',
      auswertung ? AUSWERTUNG_HASH : window.location.pathname,
    );
    zurListe(auswertung);
  }

  function aendern(f: Formular) {
    setFormular(f);
    setGeaendert(true);
    setMeldung(null);
    setFragt(false);
  }

  // Fehler lassen das Formular unberührt (NF-5).
  function misslungen(r: Ergebnis<Bericht> & { ok: false }) {
    setFehler(r.fehler);
    setGesperrt(r.status === 409);
  }

  async function speichern() {
    if (!formular) return;
    setSendet(true);
    setFehler(null);
    setMeldung(null);
    const r = await speichere(formular);
    setSendet(false);
    if (!r.ok) return misslungen(r);
    zeigen(r.daten);
    setMeldung(
      `Entwurf gespeichert um ${new Date().toLocaleTimeString('de-DE')}`,
    );
  }

  async function freigeben() {
    if (!formular) return;
    setFragt(false);
    setSendet(true);
    setFehler(null);
    setMeldung(null);
    const { ergebnis, gespeichert } = await speichereUndGibFrei(formular);
    setSendet(false);
    if (gespeichert) zeigen(gespeichert);
    if (!ergebnis.ok) {
      misslungen(ergebnis);
      if (gespeichert) setMeldung('Entwurf gespeichert, nicht freigegeben');
      return;
    }
    zeigen(ergebnis.daten);
    setMeldung('Bericht freigegeben');
  }

  const meldungen = (
    <>
      {fehler && (
        <p role="alert" style={fehlertext}>
          {fehler}
        </p>
      )}
      {meldung && (
        <p role="status">
          <strong>✓ {meldung}</strong>
        </p>
      )}
    </>
  );

  if (formular && auswahl) {
    return (
      <section>
        <Navigation aktiv={neu ? 'neu' : null} onAbmelden={onAbmelden} />
        <h2>Tagesbericht erfassen</h2>
        <fieldset
          disabled={sendet || laedt}
          style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}
        >
          <BerichtFormular
            formular={formular}
            auswahl={auswahl}
            onChange={aendern}
          />
          <hr />
          {sendet && <p role="status">Sende …</p>}
          {meldungen}
          {gesperrt && (
            <button
              type="button"
              style={knopf}
              onClick={() => {
                if (!geaendert || window.confirm(VERWERFEN)) {
                  void oeffnen(formular.id);
                }
              }}
            >
              Freigegebenen Bericht ansehen
            </button>
          )}
          {fragt ? (
            <FreigabeFrage
              onJa={() => void freigeben()}
              onNein={() => setFragt(false)}
            />
          ) : (
            <div style={reihe}>
              <button
                type="button"
                style={knopf}
                onClick={() => void speichern()}
              >
                Entwurf speichern
              </button>
              <button
                type="button"
                style={knopf}
                onClick={() => setFragt(true)}
              >
                Freigeben
              </button>
              <button type="button" style={knopf} onClick={schliessen}>
                Schließen
              </button>
            </div>
          )}
        </fieldset>
      </section>
    );
  }

  if (gelesen) {
    return (
      <section>
        <Navigation aktiv={null} onAbmelden={onAbmelden} />
        <h2>Tagesbericht</h2>
        {meldungen}
        <BerichtLesen bericht={gelesen} />
        <button type="button" style={knopf} onClick={schliessen}>
          Schließen
        </button>
      </section>
    );
  }

  if (auswertung) {
    return (
      <>
        <Navigation aktiv="auswertung" onAbmelden={onAbmelden} />
        {meldungen}
        {laedt && <p role="status">Lade …</p>}
        <Behinderungen
          filter={auswertungsFilter}
          onFilter={setAuswertungsFilter}
        />
      </>
    );
  }

  return (
    <section>
      <Navigation aktiv="berichte" onAbmelden={onAbmelden} />
      <h2>Berichte</h2>
      {meldungen}
      {laedt && <p role="status">Lade …</p>}
      <BerichtListe filter={filter} onFilter={setFilter} />
    </section>
  );
}

/** Hauptwege, auf jeder angemeldeten Seite; die aktive Seite ist kein Link. */
export function Navigation({
  aktiv,
  onAbmelden,
}: {
  aktiv: 'berichte' | 'neu' | 'auswertung' | null;
  onAbmelden: () => void;
}) {
  const eintrag = (name: string, adresse: string, ist: boolean) =>
    ist ? (
      <strong
        aria-current="page"
        style={{ ...verweis, color: farbe.flaeche, background: farbe.akzent }}
      >
        {name}
      </strong>
    ) : (
      <a href={adresse} style={verweis}>
        {name}
      </a>
    );
  return (
    <nav
      aria-label="Hauptnavigation"
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gap: 8,
        marginBottom: 16,
      }}
    >
      {eintrag('Berichte', '#', aktiv === 'berichte')}
      {eintrag('Neuer Bericht', NEU_HASH, aktiv === 'neu')}
      {eintrag('Behinderungen', AUSWERTUNG_HASH, aktiv === 'auswertung')}
      <button
        type="button"
        style={{ ...verweis, textAlign: 'left' }}
        onClick={onAbmelden}
      >
        Abmelden
      </button>
    </nav>
  );
}
