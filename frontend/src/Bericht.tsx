import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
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
  feldfehlerZuordnen,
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
  ohneBehobene,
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
  type FeldfehlerJeFeld,
  type Filter,
  type Formular,
  type ZeilenArt,
} from './bericht-logik';

/** Fehlermeldung unter einem Feld; verknüpft über aria-describedby. */
function FeldMeldung({ id, text }: { id: string; text?: string }) {
  if (!text) return null;
  return (
    <span id={id} role="alert" style={{ ...fehlertext, display: 'block' }}>
      {text}
    </span>
  );
}

function Feld({
  name,
  pflicht = false,
  hilfe,
  fehler,
  children,
}: {
  name: string;
  pflicht?: boolean;
  hilfe?: string;
  fehler?: string;
  children: (props: {
    id: string;
    'aria-invalid'?: true;
    'aria-describedby'?: string;
    'aria-required'?: true;
  }) => ReactNode;
}) {
  const id = useId();
  const beschreibung =
    [hilfe && `${id}-hilfe`, fehler && `${id}-fehler`]
      .filter(Boolean)
      .join(' ') || undefined;
  return (
    <p>
      <label htmlFor={id}>
        {name}
        {pflicht && <span aria-hidden="true"> *</span>}
      </label>
      {hilfe && (
        <span id={`${id}-hilfe`} style={{ ...beschriftung, display: 'block' }}>
          {hilfe}
        </span>
      )}
      {children({
        id,
        ...(fehler ? { 'aria-invalid': true } : {}),
        ...(beschreibung ? { 'aria-describedby': beschreibung } : {}),
        ...(pflicht ? { 'aria-required': true } : {}),
      })}
      <FeldMeldung id={`${id}-fehler`} text={fehler} />
    </p>
  );
}

/** Rahmen bei Fehlern rot, damit das Feld auch ohne Lesen auffällt. */
const feldMitFehler = (fehler?: string) =>
  fehler ? { ...feld, border: `2px solid ${farbe.fehler}` } : feld;

function Textfeld({
  name,
  wert,
  onWert,
  pflicht,
  hilfe,
  fehler,
  dezimal = false,
  ganzzahl = false,
}: {
  name: string;
  wert: string;
  onWert: (wert: string) => void;
  pflicht?: boolean;
  hilfe?: string;
  fehler?: string;
  dezimal?: boolean;
  ganzzahl?: boolean;
}) {
  return (
    <Feld name={name} pflicht={pflicht} hilfe={hilfe} fehler={fehler}>
      {(aria) => (
        <input
          {...aria}
          type="text"
          inputMode={ganzzahl ? 'numeric' : dezimal ? 'decimal' : 'text'}
          autoComplete="off"
          style={feldMitFehler(fehler)}
          value={wert}
          onChange={(e) => onWert(e.target.value)}
        />
      )}
    </Feld>
  );
}

function Mehrzeilig({
  name,
  wert,
  onWert,
  hilfe,
  fehler,
}: {
  name: string;
  wert: string;
  onWert: (wert: string) => void;
  hilfe?: string;
  fehler?: string;
}) {
  return (
    <Feld name={name} hilfe={hilfe} fehler={fehler}>
      {(aria) => (
        <textarea
          {...aria}
          rows={3}
          style={feldMitFehler(fehler)}
          value={wert}
          onChange={(e) => onWert(e.target.value)}
        />
      )}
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

/** Kopf einer Zeile mit Nummer, Name und einem Fehler der ganzen Zeile. */
function ZeilenKopf({
  titel,
  waehlbar = true,
  fehler,
}: {
  titel: string;
  waehlbar?: boolean;
  fehler?: string;
}) {
  return (
    <>
      <h4 style={{ margin: 0 }}>
        {titel}
        {!waehlbar && <span style={beschriftung}> (nicht mehr wählbar)</span>}
      </h4>
      {fehler && (
        <p role="alert" style={{ ...fehlertext, margin: '4px 0 0' }}>
          {fehler}
        </p>
      )}
    </>
  );
}

const STUNDEN_HILFE = 'Mit Komma, z. B. 7,5';

/** Nur Anzeige und Eingabe; gesendet wird in BerichtBereich. */
export function BerichtFormular({
  formular: f,
  auswahl,
  onChange,
  fehler = {},
}: {
  formular: Formular;
  auswahl: Auswahl;
  onChange: (f: Formular) => void;
  /** Meldungen des Backends je Feld (feldfehlerZuordnen). */
  fehler?: FeldfehlerJeFeld;
}) {
  const setze = (werte: Partial<Formular>) => onChange({ ...f, ...werte });
  const zeile = <A extends ZeilenArt>(
    art: A,
    id: string,
    werte: Partial<Formular[A][number]>,
  ) => onChange(mitAenderung(f, art, id, werte));

  return (
    <>
      <p style={hinweiskasten}>
        Felder mit * sind Pflicht. Alles andere kann leer bleiben.
      </p>

      <h3>1. Baustelle und Datum</h3>
      <Feld name="Baustelle" pflicht fehler={fehler.projektId}>
        {(aria) => (
          <select
            {...aria}
            style={feldMitFehler(fehler.projektId)}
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
        )}
      </Feld>
      <Feld name="Datum" pflicht fehler={fehler.berichtsdatum}>
        {(aria) => (
          <input
            {...aria}
            type="date"
            style={feldMitFehler(fehler.berichtsdatum)}
            value={f.berichtsdatum}
            onChange={(e) => setze({ berichtsdatum: e.target.value })}
          />
        )}
      </Feld>

      <h3>2. Wetter</h3>
      <Textfeld
        name="Wetter"
        hilfe="z. B. sonnig, Regen, Nebel am Morgen"
        fehler={fehler.wetterText}
        wert={f.wetterText}
        onWert={(wetterText) => setze({ wetterText })}
      />
      <Textfeld
        name="Temperatur in °C"
        hilfe="z. B. 14 oder -2,5"
        fehler={fehler.temperaturC}
        // Kein Dezimal-Tastenfeld: Dort fehlt auf manchen Geräten das Minus.
        wert={f.temperaturC}
        onWert={(temperaturC) => setze({ temperaturC })}
      />

      <h3>3. Stunden</h3>
      {f.stunden.length === 0 && (
        <p style={beschriftung}>Noch keine Stundenzeile.</p>
      )}
      {f.stunden.map((z, i) => (
        <div key={z.id} style={karte}>
          <ZeilenKopf
            titel={`Stundenzeile ${i + 1} · ${z.name}`}
            waehlbar={z.waehlbar}
            fehler={fehler[z.id]}
          />
          <Textfeld
            name="Tätigkeit"
            pflicht
            fehler={fehler[`${z.id}.taetigkeit`]}
            wert={z.taetigkeit}
            onWert={(taetigkeit) => zeile('stunden', z.id, { taetigkeit })}
          />
          <Textfeld
            name="Stunden"
            pflicht
            dezimal
            hilfe={STUNDEN_HILFE}
            fehler={fehler[`${z.id}.stunden`]}
            wert={z.stunden}
            onWert={(stunden) => zeile('stunden', z.id, { stunden })}
          />
          <Textfeld
            name="Zuschlag"
            hilfe="Nur wenn es einen gibt, z. B. Überstunden"
            fehler={fehler[`${z.id}.zuschlagArt`]}
            wert={z.zuschlagArt}
            onWert={(zuschlagArt) => zeile('stunden', z.id, { zuschlagArt })}
          />
          <Entfernen
            was={`Stundenzeile ${i + 1}`}
            onClick={() => onChange(ohneZeile(f, 'stunden', z.id))}
          />
        </div>
      ))}
      <p id="stunden-hinzufuegen">
        Stundenzeile hinzufügen für (Tätigkeit und Stunden der letzten Zeile
        werden übernommen):
      </p>
      <div role="group" aria-labelledby="stunden-hinzufuegen" style={reihe}>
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

      <h3>4. Geräte</h3>
      {f.geraete.length === 0 && <p style={beschriftung}>Noch kein Gerät.</p>}
      {f.geraete.map((z, i) => (
        <div key={z.id} style={karte}>
          <ZeilenKopf
            titel={`Gerät ${i + 1} · ${z.name}`}
            waehlbar={z.waehlbar}
            fehler={fehler[z.id]}
          />
          <Textfeld
            name="Einsatz in Stunden"
            pflicht
            dezimal
            hilfe={STUNDEN_HILFE}
            fehler={fehler[`${z.id}.stunden`]}
            wert={z.stunden}
            onWert={(stunden) => zeile('geraete', z.id, { stunden })}
          />
          <Entfernen
            was={`Gerät ${i + 1}`}
            onClick={() => onChange(ohneZeile(f, 'geraete', z.id))}
          />
        </div>
      ))}
      <p id="geraet-hinzufuegen">Gerät hinzufügen:</p>
      <div role="group" aria-labelledby="geraet-hinzufuegen" style={reihe}>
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

      <h3>5. Material</h3>
      {f.material.length === 0 && (
        <p style={beschriftung}>Noch kein Material.</p>
      )}
      {f.material.map((z, i) => (
        <div key={z.id} style={karte}>
          <ZeilenKopf titel={`Material ${i + 1}`} fehler={fehler[z.id]} />
          <Textfeld
            name="Bezeichnung"
            pflicht
            hilfe="z. B. Beton C25/30"
            fehler={fehler[`${z.id}.bezeichnung`]}
            wert={z.bezeichnung}
            onWert={(bezeichnung) => zeile('material', z.id, { bezeichnung })}
          />
          <Textfeld
            name="Menge"
            pflicht
            dezimal
            hilfe="Zahl, z. B. 3,5"
            fehler={fehler[`${z.id}.menge`]}
            wert={z.menge}
            onWert={(menge) => zeile('material', z.id, { menge })}
          />
          <Textfeld
            name="Einheit"
            pflicht
            hilfe="z. B. m3, t, Stück"
            fehler={fehler[`${z.id}.einheit`]}
            wert={z.einheit}
            onWert={(einheit) => zeile('material', z.id, { einheit })}
          />
          <Entfernen
            was={`Material ${i + 1}`}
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

      <h3>6. Vorkommnisse und Bemerkung</h3>
      <Mehrzeilig
        name="Vorkommnisse"
        hilfe="Was sonst passiert ist; Unterbrechungen bitte unter 7. Behinderungen"
        fehler={fehler.vorkommnisse}
        wert={f.vorkommnisse}
        onWert={(vorkommnisse) => setze({ vorkommnisse })}
      />
      <Mehrzeilig
        name="Bemerkung"
        fehler={fehler.bemerkung}
        wert={f.bemerkung}
        onWert={(bemerkung) => setze({ bemerkung })}
      />

      <h3>7. Behinderungen</h3>
      <p style={beschriftung}>
        Nur ausfüllen, wenn die Arbeit unterbrochen wurde, z. B. durch Wetter
        oder fehlende Lieferung.
      </p>
      {f.behinderungen.map((z, i) => {
        const artFehler = fehler[`${z.id}.art`];
        return (
          <div key={z.id} style={karte}>
            <ZeilenKopf titel={`Behinderung ${i + 1}`} fehler={fehler[z.id]} />
            <p id={`${z.id}-art`} style={{ marginBottom: 4 }}>
              Art<span aria-hidden="true"> *</span>
            </p>
            <div role="group" aria-labelledby={`${z.id}-art`} style={reihe}>
              {(Object.keys(behinderungArten) as BehinderungArt[]).map(
                (art) => (
                  <button
                    key={art}
                    type="button"
                    aria-pressed={z.art === art}
                    style={{
                      ...knopf,
                      border: `2px solid ${artFehler ? farbe.fehler : farbe.akzent}`,
                      background: z.art === art ? farbe.akzent : farbe.flaeche,
                      color: z.art === art ? farbe.flaeche : farbe.akzent,
                    }}
                    onClick={() => zeile('behinderungen', z.id, { art })}
                  >
                    {behinderungArten[art]}
                  </button>
                ),
              )}
            </div>
            {artFehler && (
              <p role="alert" style={{ ...fehlertext, margin: '4px 0 0' }}>
                {artFehler}
              </p>
            )}
            <Textfeld
              name="Dauer der Unterbrechung in Stunden"
              pflicht
              dezimal
              hilfe={STUNDEN_HILFE}
              fehler={fehler[`${z.id}.ausfallstunden`]}
              wert={z.ausfallstunden}
              onWert={(ausfallstunden) =>
                zeile('behinderungen', z.id, { ausfallstunden })
              }
            />
            <Textfeld
              name="Anzahl betroffener Personen"
              pflicht
              ganzzahl
              hilfe="Ganze Zahl, mindestens 1"
              fehler={fehler[`${z.id}.betroffenePersonen`]}
              wert={z.betroffenePersonen}
              onWert={(betroffenePersonen) =>
                zeile('behinderungen', z.id, { betroffenePersonen })
              }
            />
            <Textfeld
              name="Kurze Beschreibung"
              pflicht
              fehler={fehler[`${z.id}.beschreibung`]}
              wert={z.beschreibung}
              onWert={(beschreibung) =>
                zeile('behinderungen', z.id, { beschreibung })
              }
            />
            <Entfernen
              was={`Behinderung ${i + 1}`}
              onClick={() => onChange(ohneZeile(f, 'behinderungen', z.id))}
            />
          </div>
        );
      })}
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
  // Der Knopf „Freigeben“ verschwindet; ohne das stünde der Fokus im Leeren.
  const frage = useRef<HTMLDivElement>(null);
  useEffect(() => frage.current?.focus(), []);
  return (
    <div
      ref={frage}
      tabIndex={-1}
      role="group"
      aria-label="Freigabe bestätigen"
      style={karte}
    >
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

/**
 * Setzt den Fokus auf die erste Hauptüberschrift im Bereich. tabindex -1 macht
 * sie fokussierbar, ohne sie in die Tab-Reihenfolge aufzunehmen.
 */
export function ueberschriftFokussieren(bereich: HTMLElement | null) {
  const ueberschrift = bereich?.querySelector('h2');
  if (!ueberschrift) return;
  ueberschrift.setAttribute('tabindex', '-1');
  ueberschrift.focus();
}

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
  const [feldFehler, setFeldFehler] = useState<FeldfehlerJeFeld>({});

  // Beim Wechsel der Ansicht springt der Fokus auf die Überschrift. Sonst
  // bliebe er auf dem verschwundenen Link, und mit der Tastatur ginge es oben
  // auf der Seite weiter.
  const bereich = useRef<HTMLDivElement>(null);
  const ansicht = formular
    ? `formular:${neu ? 'neu' : formular.id}`
    : gelesen
      ? `lesen:${gelesen.id}`
      : auswertung
        ? 'auswertung'
        : 'liste';
  const vorigeAnsicht = useRef(ansicht);
  useEffect(() => {
    if (vorigeAnsicht.current === ansicht) return;
    vorigeAnsicht.current = ansicht;
    ueberschriftFokussieren(bereich.current);
  }, [ansicht]);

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
    setFeldFehler({});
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
    setFeldFehler({});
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
    setFeldFehler({});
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
    // Wer ein markiertes Feld ändert, lässt dessen Meldung verschwinden.
    if (formular) setFeldFehler((alt) => ohneBehobene(alt, formular, f));
    setFormular(f);
    setGeaendert(true);
    setMeldung(null);
    setFragt(false);
  }

  /**
   * Fehler lassen das Formular unberührt (NF-5). Meldungen zu Feldern stehen
   * am Feld; unten bleibt eine Zusammenfassung.
   */
  function misslungen(
    r: Ergebnis<Bericht> & { ok: false },
    gesendet: Formular,
  ) {
    const zuFeldern = r.felder ? feldfehlerZuordnen(gesendet, r.felder) : {};
    const anzahl = Object.keys(zuFeldern).length;
    setFeldFehler(zuFeldern);
    setFehler(
      anzahl
        ? `${anzahl === 1 ? 'Eine Angabe fehlt oder ist' : `${anzahl} Angaben fehlen oder sind`} ungültig. ${
            anzahl === 1 ? 'Sie ist' : 'Sie sind'
          } im Formular markiert:\n${r.fehler}`
        : r.fehler,
    );
    setGesperrt(r.status === 409);
  }

  async function speichern() {
    if (!formular) return;
    setSendet(true);
    setFehler(null);
    setMeldung(null);
    const r = await speichere(formular);
    setSendet(false);
    if (!r.ok) return misslungen(r, formular);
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
      // Nach dem Speichern gilt der gespeicherte Stand, auch für die Pfade.
      misslungen(ergebnis, gespeichert ? ausBericht(gespeichert) : formular);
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
      <section ref={bereich}>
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
            fehler={feldFehler}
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
      <section ref={bereich}>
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
      <div ref={bereich}>
        <Navigation aktiv="auswertung" onAbmelden={onAbmelden} />
        {meldungen}
        {laedt && <p role="status">Lade …</p>}
        <Behinderungen
          filter={auswertungsFilter}
          onFilter={setAuswertungsFilter}
        />
      </div>
    );
  }

  return (
    <section ref={bereich}>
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
