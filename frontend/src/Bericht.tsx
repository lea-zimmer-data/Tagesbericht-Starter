import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { control } from './common';
import {
  ausBericht,
  behinderungArten,
  berichtHash,
  berichtIdAusHash,
  gemerkterEntwurf,
  ladeAuswahl,
  ladeBericht,
  leeresFormular,
  merkeEntwurf,
  mitAenderung,
  mitBehinderung,
  mitGeraet,
  mitMaterial,
  mitStunde,
  ohneZeile,
  speichere,
  speichereUndGibFrei,
  type Auswahl,
  type BehinderungArt,
  type Bericht,
  type Ergebnis,
  type Formular,
} from './bericht-logik';

// NF-4: mindestens 48 × 48 px. Felder über die volle Breite des Smartphones.
const knopf: CSSProperties = { ...control, minWidth: 48, padding: '0 16px' };
const feld: CSSProperties = {
  ...control,
  width: '100%',
  boxSizing: 'border-box',
};
const reihe: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8 };
const karte: CSSProperties = {
  border: '1px solid #767676',
  borderRadius: 8,
  padding: 12,
  margin: '12px 0',
};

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

const datumDe = (iso: string) => iso.split('-').reverse().join('.');

export function BerichtLesen({ bericht: b }: { bericht: Bericht }) {
  return (
    <article>
      <dl>
        <dt>Status</dt>
        <dd>
          {b.status}
          {b.freigegebenAm &&
            ` am ${new Date(b.freigegebenAm).toLocaleString('de-DE')}`}
        </dd>
        <dt>Erfasst von</dt>
        <dd>{b.erfasstVon}</dd>
        <dt>Projekt</dt>
        <dd>
          {b.projekt.nummer} {b.projekt.name}
        </dd>
        <dt>Datum</dt>
        <dd>{datumDe(b.berichtsdatum)}</dd>
        <dt>Wetter</dt>
        <dd>
          {b.wetterText ?? '–'}
          {b.temperaturC !== null && `, ${de(b.temperaturC)} °C`}
        </dd>
        <dt>Stunden</dt>
        {b.stunden.map((z) => (
          <dd key={z.id}>
            {z.mitarbeiterName}: {z.taetigkeit}, {de(z.stunden)} h
            {z.zuschlagArt && `, ${z.zuschlagArt}`}
          </dd>
        ))}
        <dt>Geräte</dt>
        {b.geraete.map((z) => (
          <dd key={z.id}>
            {z.geraetName}: {de(z.stunden)} h
          </dd>
        ))}
        <dt>Material</dt>
        {b.material.map((z) => (
          <dd key={z.id}>
            {z.bezeichnung}: {de(z.menge)} {z.einheit}
          </dd>
        ))}
        <dt>Bemerkung</dt>
        <dd style={{ whiteSpace: 'pre-wrap' }}>{b.bemerkung ?? '–'}</dd>
        <dt>Vorkommnisse</dt>
        <dd style={{ whiteSpace: 'pre-wrap' }}>{b.vorkommnisse ?? '–'}</dd>
        <dt>Behinderungen</dt>
        {b.behinderungen.map((z) => (
          <dd key={z.id}>
            {behinderungArten[z.art]}: {de(z.ausfallstunden)} h,{' '}
            {z.betroffenePersonen} Personen, {z.beschreibung}
          </dd>
        ))}
      </dl>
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
}: {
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

  useEffect(() => {
    onUngespeichert(geaendert);
    if (!geaendert) return;
    const warnen = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warnen);
    return () => window.removeEventListener('beforeunload', warnen);
  }, [geaendert, onUngespeichert]);

  // Einmal beim Start: Bericht aus der Adresse öffnen.
  useEffect(() => {
    const id = berichtIdAusHash(window.location.hash);
    if (id) void oeffnen(id);
  }, []);

  function zeigen(bericht: Bericht) {
    const entwurf = bericht.status === 'entwurf' && bericht.eigener;
    setFormular(entwurf ? ausBericht(bericht) : null);
    setGelesen(entwurf ? null : bericht);
    setGeaendert(false);
    setGesperrt(false);
    merkeEntwurf(entwurf ? bericht.id : null);
    window.history.replaceState(null, '', berichtHash(bericht.id));
  }

  async function auswahlLaden(): Promise<boolean> {
    const r = await ladeAuswahl();
    if (r.ok) setAuswahl(r.daten);
    else setFehler(r.fehler);
    return r.ok;
  }

  async function oeffnen(id: string) {
    setSendet(true);
    setFehler(null);
    setMeldung(null);
    const [, r] = await Promise.all([auswahlLaden(), ladeBericht(id)]);
    setSendet(false);
    if (r.ok) zeigen(r.daten);
    else {
      setFehler(r.fehler);
      // Gelöschte Adresse oder anderes Konto auf diesem Gerät.
      if (r.status === 404) merkeEntwurf(null);
    }
  }

  async function neu() {
    setSendet(true);
    setFehler(null);
    setMeldung(null);
    const ok = await auswahlLaden();
    setSendet(false);
    if (!ok) return;
    setGelesen(null);
    setGeaendert(false);
    setGesperrt(false);
    setFormular(leeresFormular());
  }

  function schliessen() {
    if (geaendert && !window.confirm(VERWERFEN)) return;
    setFormular(null);
    setGelesen(null);
    setGeaendert(false);
    setGesperrt(false);
    setFragt(false);
    setFehler(null);
    setMeldung(null);
    window.history.replaceState(null, '', window.location.pathname);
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
        <p role="alert" style={{ whiteSpace: 'pre-line', color: '#a30000' }}>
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
        <h2>Tagesbericht erfassen</h2>
        <fieldset
          disabled={sendet}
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
        <h2>Tagesbericht</h2>
        {meldungen}
        <BerichtLesen bericht={gelesen} />
        <button type="button" style={knopf} onClick={schliessen}>
          Schließen
        </button>
      </section>
    );
  }

  const gemerkt = gemerkterEntwurf();
  return (
    <section>
      <h2>Tagesbericht</h2>
      {meldungen}
      <div style={reihe}>
        <button
          type="button"
          style={knopf}
          disabled={sendet}
          onClick={() => void neu()}
        >
          Neuer Bericht
        </button>
        {gemerkt && (
          <button
            type="button"
            style={knopf}
            disabled={sendet}
            onClick={() => void oeffnen(gemerkt)}
          >
            Letzten Entwurf öffnen
          </button>
        )}
      </div>
    </section>
  );
}
