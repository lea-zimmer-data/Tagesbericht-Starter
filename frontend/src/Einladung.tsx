import { useState, type FormEvent } from 'react';
import { stoerungsText } from './bericht-logik';
import { rolleLabels, type Rolle } from './common';
import { fehlertext, feld, knopf } from './stil';

const PRAEFIX = '#einladung=';

/** Token aus dem Fragment der Adresse. Fragmente gehen nicht an den Server. */
export function tokenFromHash(hash: string): string | null {
  return hash.startsWith(PRAEFIX) ? hash.slice(PRAEFIX.length) || null : null;
}

export function einladungLink(origin: string, token: string): string {
  return `${origin}/${PRAEFIX}${token}`;
}

type Result<T> = { ok: true; daten: T } | { ok: false; fehler: string };

async function post<T>(
  url: string,
  body: object,
  fehlerText: string,
  fetchFn: typeof fetch,
): Promise<Result<T>> {
  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true, daten: (await res.json()) as T };
    if (res.status >= 500) {
      const fall = res.status >= 502 && res.status <= 504 ? 'server' : 'intern';
      return { ok: false, fehler: stoerungsText(fall, true) };
    }
    const antwort = (await res.json().catch(() => ({}))) as {
      fehler?: string;
    };
    return { ok: false, fehler: antwort.fehler ?? fehlerText };
  } catch {
    return { ok: false, fehler: stoerungsText('verbindung', true) };
  }
}

export interface NeueEinladung {
  email: string;
  rolle: Rolle;
  gueltigBis: string;
  token: string;
}

export function einladen(
  email: string,
  rolle: Rolle,
  fetchFn: typeof fetch = fetch,
) {
  return post<NeueEinladung>(
    '/api/einladungen',
    { email, rolle },
    'Einladen fehlgeschlagen',
    fetchFn,
  );
}

/** Fehlertext, wenn der Name fehlt oder nur aus Leerzeichen besteht. */
export function pruefeName(name: string): string | null {
  return name.trim() ? null : 'Bitte Namen angeben';
}

export function einloesen(
  token: string,
  name: string,
  passwort: string,
  fetchFn: typeof fetch = fetch,
) {
  return post<{ email: string }>(
    '/api/einladungen/einloesen',
    { token, name: name.trim(), passwort },
    'Einlösen fehlgeschlagen',
    fetchFn,
  );
}

export function EinladungLink({
  einladung,
  origin,
}: {
  einladung: NeueEinladung;
  origin: string;
}) {
  const [kopiert, setKopiert] = useState<boolean | null>(null);
  const link = einladungLink(origin, einladung.token);

  async function kopieren() {
    try {
      await navigator.clipboard.writeText(link);
      setKopiert(true);
    } catch {
      setKopiert(false);
    }
  }

  return (
    <div>
      <p>
        Link für {einladung.email} ({rolleLabels[einladung.rolle]}), gültig bis{' '}
        {new Date(einladung.gueltigBis).toLocaleString('de-DE')}. Er wird nur
        jetzt angezeigt.
      </p>
      <p>
        <input
          aria-label="Einladungslink"
          readOnly
          size={60}
          style={feld}
          value={link}
          onFocus={(e) => e.target.select()}
        />
      </p>
      <button type="button" style={knopf} onClick={kopieren}>
        Link kopieren
      </button>
      {kopiert !== null && (
        <p role="status">
          {kopiert ? 'Kopiert' : 'Bitte den Link von Hand kopieren'}
        </p>
      )}
    </div>
  );
}

export function EinladenForm() {
  const [email, setEmail] = useState('');
  const [rolle, setRolle] = useState<Rolle>('mitarbeiter');
  const [einladung, setEinladung] = useState<NeueEinladung | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [sendet, setSendet] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSendet(true);
    setFehler(null);
    setEinladung(null);
    const result = await einladen(email, rolle);
    setSendet(false);
    if (result.ok) {
      setEinladung(result.daten);
      setEmail('');
    } else {
      setFehler(result.fehler);
    }
  }

  return (
    <section>
      <form onSubmit={submit}>
        <h2>Nutzer einladen</h2>
        <p>
          <label>
            E-Mail
            <br />
            <input
              type="email"
              autoComplete="off"
              required
              style={feld}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
        </p>
        <p>
          <label>
            Rolle
            <br />
            <select
              style={feld}
              value={rolle}
              onChange={(e) => setRolle(e.target.value as Rolle)}
            >
              <option value="mitarbeiter">{rolleLabels.mitarbeiter}</option>
              <option value="bauleitung">{rolleLabels.bauleitung}</option>
            </select>
          </label>
        </p>
        {fehler && (
          <p role="alert" style={fehlertext}>
            {fehler}
          </p>
        )}
        <button type="submit" style={knopf} disabled={sendet}>
          Einladen
        </button>
      </form>
      {einladung && (
        <EinladungLink
          key={einladung.token}
          einladung={einladung}
          origin={window.location.origin}
        />
      )}
    </section>
  );
}

export function EinloesenForm({
  token,
  onEingeloest,
}: {
  token: string;
  onEingeloest: () => void;
}) {
  const [name, setName] = useState('');
  const [passwort, setPasswort] = useState('');
  const [fehler, setFehler] = useState<string | null>(null);
  const [sendet, setSendet] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const nameFehler = pruefeName(name);
    setFehler(nameFehler);
    if (nameFehler) return;
    setSendet(true);
    const result = await einloesen(token, name, passwort);
    setSendet(false);
    if (result.ok) {
      setPasswort('');
      onEingeloest();
    } else {
      setFehler(result.fehler);
    }
  }

  return (
    <form onSubmit={submit}>
      <h2>Einladung einlösen</h2>
      <p>
        <label>
          Name (Pflichtfeld)
          <br />
          <input
            type="text"
            autoComplete="name"
            required
            maxLength={200}
            style={feld}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      </p>
      <p>
        <label>
          Passwort (mindestens 12 Zeichen)
          <br />
          <input
            type="password"
            autoComplete="new-password"
            required
            minLength={12}
            style={feld}
            value={passwort}
            onChange={(e) => setPasswort(e.target.value)}
          />
        </label>
      </p>
      {fehler && (
        <p role="alert" style={fehlertext}>
          {fehler}
        </p>
      )}
      <button type="submit" style={knopf} disabled={sendet}>
        Konto anlegen
      </button>
    </form>
  );
}
