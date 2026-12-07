import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { Inhalt } from './App';
import {
  EinladenForm,
  EinladungLink,
  EinloesenForm,
  einladen,
  einladungLink,
  einloesen,
  pruefeName,
  tokenFromHash,
} from './Einladung';

function fakeFetch(status: number, body: unknown) {
  return vi.fn(async () => ({
    ok: status < 300,
    status,
    json: async () => body,
  })) as unknown as typeof fetch;
}

const profil = {
  name: 'Henrike Sommerfeld',
  email: 'henrike.sommerfeld@morgenrot.example',
  rolle: 'bauleitung' as const,
  organisation: { name: 'Hochbau Morgenrot GmbH' },
};

const einladung = {
  email: 'neu@morgenrot.example',
  rolle: 'mitarbeiter' as const,
  gueltigBis: '2026-12-08T08:00:00.000Z',
  token: 'abc_-123',
};

describe('Einladungslink', () => {
  it('trägt den Token im Fragment und wird wieder gelesen', () => {
    const link = einladungLink('https://demo.example', 'abc_-123');
    expect(link).toBe('https://demo.example/#einladung=abc_-123');
    expect(tokenFromHash(new URL(link).hash)).toBe('abc_-123');
  });

  it('erkennt Adressen ohne Einladung', () => {
    for (const hash of ['', '#', '#einladung=', '#anderes=abc']) {
      expect(tokenFromHash(hash)).toBeNull();
    }
  });
});

describe('API-Aufrufe', () => {
  it('lädt mit E-Mail und Rolle ein', async () => {
    const fetchFn = fakeFetch(201, einladung);
    expect(await einladen(einladung.email, 'mitarbeiter', fetchFn)).toEqual({
      ok: true,
      daten: einladung,
    });
    const [url, init] = vi.mocked(fetchFn).mock.calls[0]!;
    expect(url).toBe('/api/einladungen');
    expect(JSON.parse(init!.body as string)).toEqual({
      email: einladung.email,
      rolle: 'mitarbeiter',
    });
  });

  it('löst mit Token, getrimmtem Namen und Passwort ein', async () => {
    const fetchFn = fakeFetch(201, { email: einladung.email });
    expect((await einloesen('t', '  Neu ', 'geheim', fetchFn)).ok).toBe(true);
    const [url, init] = vi.mocked(fetchFn).mock.calls[0]!;
    expect(url).toBe('/api/einladungen/einloesen');
    expect(JSON.parse(init!.body as string)).toEqual({
      token: 't',
      name: 'Neu',
      passwort: 'geheim',
    });
  });

  it('zeigt die Meldung des Backends', async () => {
    const fehler = 'Einladung ist nicht gültig';
    expect(
      await einloesen('t', 'Neu', 'geheim', fakeFetch(400, { fehler })),
    ).toEqual({ ok: false, fehler });
  });
});

describe('Name beim Einlösen', () => {
  it('lehnt leere Namen und nur Leerzeichen ab', () => {
    for (const name of ['', '   ', '\t']) {
      expect(pruefeName(name)).toBe('Bitte Namen angeben');
    }
    expect(pruefeName(' Neu ')).toBeNull();
  });

  it('ist im Formular ein Pflichtfeld', () => {
    const html = renderToString(
      <EinloesenForm token="t" onEingeloest={() => {}} />,
    );
    expect(html).toContain('Name (Pflichtfeld)');
    const feld = html.match(/<input[^>]*autoComplete="name"[^>]*>/i)?.[0];
    expect(feld).toMatch(/\brequired\b/);
  });
});

describe('Oberfläche', () => {
  const props = { onLogin() {}, onLogout() {}, onEingeloest() {} };
  const render = (p: typeof profil | null, token: string | null) =>
    renderToString(<Inhalt {...props} profil={p} token={token} />);

  it('zeigt die Formulare und den Link', () => {
    expect(renderToString(<EinladenForm />)).toContain('Nutzer einladen');
    expect(
      renderToString(<EinloesenForm token="t" onEingeloest={() => {}} />),
    ).toContain('Einladung einlösen');
    expect(
      renderToString(
        <EinladungLink einladung={einladung} origin="https://demo.example" />,
      ),
    ).toContain('https://demo.example/#einladung=abc_-123');
  });

  it('zeigt das Einladen nur der Bauleitung', () => {
    expect(render(profil, null)).toContain('Nutzer einladen');
    const mitarbeiter = { ...profil, rolle: 'mitarbeiter' as const };
    expect(
      renderToString(<Inhalt {...props} profil={mitarbeiter} token={null} />),
    ).not.toContain('Nutzer einladen');
  });

  it('zeigt mit Link das Einlösen, angemeldet nur den Hinweis', () => {
    expect(render(null, 't')).toContain('Einladung einlösen');
    const html = render(profil, 't');
    expect(html).toContain('Zum Einlösen der Einladung zuerst abmelden.');
    expect(html).toContain('Abmelden');
    expect(html).not.toContain('Konto anlegen');
  });

  it('zeigt ohne Link und ohne Sitzung die Anmeldung', () => {
    expect(render(null, null)).toContain('type="email"');
  });
});
