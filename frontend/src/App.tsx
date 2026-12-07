import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { BerichtBereich } from './Bericht';
import { stoerungsText } from './bericht-logik';
import { rolleLabels, type Rolle } from './common';
import {
  abstand,
  beschriftung,
  farbe,
  feld,
  fehlertext,
  karte,
  knopf,
} from './stil';
import { EinladenForm, EinloesenForm, tokenFromHash } from './Einladung';

export type State = 'laedt' | 'erreichbar' | 'nicht-erreichbar' | 'fehler';

/** Nur Störungen sind eine Meldung wert; im Normalfall bleibt die Zeile leer. */
export const labels: Record<State, string | null> = {
  laedt: null,
  erreichbar: null,
  'nicht-erreichbar':
    'Die Datenbank ist gerade nicht erreichbar. Bitte später erneut versuchen.',
  fehler:
    'Der Server ist gerade nicht erreichbar. Bitte später erneut versuchen.',
};

export async function loadHealthState(
  fetchFn: typeof fetch = fetch,
): Promise<State> {
  try {
    const res = await fetchFn('/health');
    const body = (await res.json()) as { datenbank?: boolean };
    return body.datenbank ? 'erreichbar' : 'nicht-erreichbar';
  } catch {
    return 'fehler';
  }
}

export interface Profil {
  name: string;
  email: string;
  rolle: Rolle;
  organisation: { name: string };
}

/** Aktuelle Sitzung oder null, wenn nicht angemeldet. */
export async function loadSession(
  fetchFn: typeof fetch = fetch,
): Promise<Profil | null> {
  try {
    const res = await fetchFn('/api/sitzung');
    return res.ok ? ((await res.json()) as Profil) : null;
  } catch {
    return null;
  }
}

export type LoginResult =
  { ok: true; profil: Profil } | { ok: false; fehler: string };

export async function login(
  email: string,
  passwort: string,
  fetchFn: typeof fetch = fetch,
): Promise<LoginResult> {
  try {
    const res = await fetchFn('/api/anmeldung', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, passwort }),
    });
    if (res.ok) return { ok: true, profil: (await res.json()) as Profil };
    if (res.status >= 500) {
      return {
        ok: false,
        fehler: stoerungsText(
          res.status <= 504 && res.status >= 502 ? 'server' : 'intern',
          false,
        ),
      };
    }
    const body = (await res.json().catch(() => ({}))) as { fehler?: string };
    return { ok: false, fehler: body.fehler ?? 'Anmeldung fehlgeschlagen' };
  } catch {
    return { ok: false, fehler: stoerungsText('verbindung', false) };
  }
}

export async function logout(fetchFn: typeof fetch = fetch): Promise<void> {
  await fetchFn('/api/abmeldung', { method: 'POST' });
}

/** Kopf jeder Seite: wer angemeldet ist und für welche Organisation. */
export function Kopf({ profil }: { profil: Profil | null | undefined }) {
  return (
    <header style={{ padding: `${abstand.mittel}px 0` }}>
      <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Tagesbericht</h1>
      {profil && (
        <p style={{ margin: '4px 0 0', ...beschriftung }}>
          {profil.organisation.name} · {profil.name} (
          {rolleLabels[profil.rolle]})
        </p>
      )}
    </header>
  );
}

export function LoginForm({ onLogin }: { onLogin: (profil: Profil) => void }) {
  const [email, setEmail] = useState('');
  const [passwort, setPasswort] = useState('');
  const [fehler, setFehler] = useState<string | null>(null);
  const [sendet, setSendet] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSendet(true);
    const result = await login(email, passwort);
    setSendet(false);
    if (result.ok) {
      setPasswort('');
      onLogin(result.profil);
    } else {
      setFehler(result.fehler);
    }
  }

  return (
    <form onSubmit={submit}>
      <h2>Anmelden</h2>
      <p>
        Digitaler Tagesbericht für Baustellen: Stunden, Geräte, Material und
        Behinderungen erfassen und wiederfinden. Demo mit erfundenen Daten.
      </p>
      <p>
        <label>
          E-Mail
          <br />
          <input
            type="email"
            autoComplete="username"
            required
            style={feld}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
      </p>
      <p>
        <label>
          Passwort
          <br />
          <input
            type="password"
            autoComplete="current-password"
            required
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
        Anmelden
      </button>
    </form>
  );
}

/** Inhalt nach geprüfter Sitzung; token stammt aus dem Einladungslink. */
export function Inhalt({
  profil,
  token,
  onLogin,
  onLogout,
  onEingeloest,
  onUngespeichert = () => {},
}: {
  profil: Profil | null;
  token: string | null;
  onLogin: (profil: Profil) => void;
  onLogout: () => void;
  onEingeloest: () => void;
  onUngespeichert?: (ungespeichert: boolean) => void;
}) {
  if (profil) {
    return (
      <>
        {token && (
          <p role="alert" style={fehlertext}>
            Zum Einlösen der Einladung zuerst abmelden.
          </p>
        )}
        <BerichtBereich
          onUngespeichert={onUngespeichert}
          onAbmelden={onLogout}
        />
        {/* Nebenaufgabe der Bauleitung: zugeklappt unter der Arbeit. */}
        {!token && profil.rolle === 'bauleitung' && (
          <details style={{ ...karte, marginTop: abstand.gross }}>
            <summary
              style={{ minHeight: 48, width: '100%', padding: '12px 0' }}
            >
              Nutzer einladen
            </summary>
            <EinladenForm />
          </details>
        )}
      </>
    );
  }
  if (token) {
    // key: Ein anderer Link beginnt mit einem leeren Formular.
    return (
      <EinloesenForm key={token} token={token} onEingeloest={onEingeloest} />
    );
  }
  return <LoginForm onLogin={onLogin} />;
}

export function App() {
  const [state, setState] = useState<State>('laedt');
  // undefined = Sitzung wird geprüft, null = nicht angemeldet.
  const [profil, setProfil] = useState<Profil | null | undefined>(undefined);
  const [token, setToken] = useState<string | null>(null);
  const [eingeloest, setEingeloest] = useState(false);
  const ungespeichert = useRef(false);
  const merkeUngespeichert = useCallback((wert: boolean) => {
    ungespeichert.current = wert;
  }, []);

  useEffect(() => {
    const lesen = () => setToken(tokenFromHash(window.location.hash));
    lesen();
    window.addEventListener('hashchange', lesen);
    return () => window.removeEventListener('hashchange', lesen);
  }, []);

  useEffect(() => {
    let active = true;
    loadHealthState().then((next) => {
      if (active) setState(next);
    });
    loadSession().then((next) => {
      if (active) setProfil(next);
    });
    return () => {
      active = false;
    };
  }, []);

  async function abmelden() {
    if (
      ungespeichert.current &&
      !window.confirm('Nicht gespeicherte Eingaben verwerfen?')
    ) {
      return;
    }
    ungespeichert.current = false;
    await logout().catch(() => {});
    setProfil(null);
  }

  function nachEinloesen() {
    // Den verbrauchten Token aus Adresse und Verlauf entfernen.
    window.history.replaceState(null, '', window.location.pathname);
    setToken(null);
    setEingeloest(true);
  }

  function angemeldet(next: Profil) {
    setEingeloest(false);
    setProfil(next);
  }

  return (
    <div
      style={{ minHeight: '100vh', background: farbe.seite, color: farbe.text }}
    >
      <main
        style={{
          maxWidth: 720,
          margin: '0 auto',
          padding: `0 16px ${abstand.gross}px`,
        }}
      >
        <Kopf profil={profil} />
        {labels[state] && (
          <p role="alert" style={fehlertext}>
            {labels[state]}
          </p>
        )}
        {profil === undefined ? (
          <p>Prüfe Anmeldung …</p>
        ) : (
          <>
            {eingeloest && !token && (
              <p role="status">Konto angelegt. Bitte anmelden.</p>
            )}
            <Inhalt
              profil={profil}
              token={token}
              onLogin={angemeldet}
              onLogout={abmelden}
              onEingeloest={nachEinloesen}
              onUngespeichert={merkeUngespeichert}
            />
          </>
        )}
      </main>
    </div>
  );
}
