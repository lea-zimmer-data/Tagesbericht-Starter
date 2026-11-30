// Tagesbericht erfassen und freigeben (F-05, F-16). Nur in einem Bereich mit
// requireSession registrieren: Jeder Zugriff läuft über request.mandant.run,
// also in einer Transaktion je Anfrage unter RLS.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Feldfehler } from './bericht-eingabe.js';
import { ladeAuswahl, ladeBericht } from './bericht-lesen.js';

/** Bricht die Transaktion ab (Rollback) und wird zur Antwort. */
export class BerichtFehler extends Error {
  constructor(
    readonly code: 400 | 403 | 404 | 409,
    meldung: string,
    readonly felder?: Feldfehler[],
  ) {
    super(meldung);
  }
}

// Gleicher Text für unbekannt, fremder Mitarbeiter und fremde Organisation.
export const nichtGefunden = () =>
  new BerichtFehler(404, 'Bericht nicht gefunden');

type MitId = { Params: { id: string } };

function pfadId(id: string): string {
  const r = z.uuid().safeParse(id);
  if (!r.success) throw nichtGefunden();
  return r.data.toLowerCase();
}

export async function berichtRoutes(app: FastifyInstance) {
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof BerichtFehler) {
      return reply
        .code(error.code)
        .send({ fehler: error.message, felder: error.felder });
    }
    throw error;
  });

  app.get('/auswahl', (request) => request.mandant!.run(ladeAuswahl));

  app.get<MitId>('/berichte/:id', (request) => {
    const id = pfadId(request.params.id);
    const { benutzerId, run } = request.mandant!;
    return run(async (tx) => {
      const bericht = await ladeBericht(tx, id, benutzerId);
      if (!bericht) throw nichtGefunden();
      return bericht;
    });
  });
}
