import { randomBytes } from 'node:crypto';
import { DrizzleQueryError } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import type { Db } from './db.js';
import { fehlerFuersLog } from './fehler.js';

const GEHEIM = 'geheimer-parameter';
const datenbankFehler = () =>
  new DrizzleQueryError(
    'insert into benutzer values ($1)',
    [GEHEIM],
    Object.assign(new Error(`Zeile ${GEHEIM}`), {
      code: '23514',
      table_name: 'benutzer',
      constraint_name: 'regel',
      detail: `Failing row contains (${GEHEIM})`,
    }),
  );

const app = buildApp({
  checkDb: async () => {
    throw new Error(`intern ${GEHEIM}`);
  },
  api: {
    db: {
      execute: async () => {
        throw datenbankFehler();
      },
    } as unknown as Db,
    // Wegwerfschlüssel nur für diesen Testlauf.
    sessionKey: randomBytes(32).toString('hex'),
    secureCookie: true,
  },
});
afterAll(() => app.close());

describe('Unerwartete Fehler', () => {
  it.each([
    ['Datenbankfehler in einer API-Route', 'POST', '/api/anmeldung'],
    ['anderer Fehler', 'GET', '/health'],
  ] as const)('%s: 500 ohne Einzelheiten', async (_, method, url) => {
    const res = await app.inject({
      method,
      url,
      ...(method === 'POST' && { payload: { email: 'a', passwort: 'b' } }),
    });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ fehler: 'Fehler im Server' });
    const alles = JSON.stringify(res.headers) + res.body;
    expect(alles).not.toContain(GEHEIM);
    expect(alles).not.toContain('insert');
  });

  it('behält 4xx des Frameworks (kaputtes JSON, falscher Typ)', async () => {
    for (const [type, status] of [
      ['application/json', 400],
      ['application/xml', 415],
    ] as const) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/anmeldung',
        headers: { 'content-type': type },
        payload: '{kaputt',
      });
      expect(res.statusCode).toBe(status);
      expect(res.json()).toEqual({ fehler: 'Anfrage ist ungültig' });
    }
  });
});

describe('Protokoll', () => {
  it('nennt SQL und Fehlercode, aber keine Parameter und Zeileninhalte', () => {
    const log = fehlerFuersLog(datenbankFehler());
    expect(log).toEqual({
      art: 'datenbank',
      sql: 'insert into benutzer values ($1)',
      code: '23514',
      tabelle: 'benutzer',
      constraint: 'regel',
    });
  });

  it('nennt bei anderen Fehlern Meldung und Stack', () => {
    expect(fehlerFuersLog(new TypeError('x'))).toMatchObject({
      art: 'TypeError',
      meldung: 'x',
      stack: expect.any(String),
    });
  });
});
