// Tagesbericht erfassen und freigeben (F-05, F-16). Nur in einem Bereich mit
// requireSession registrieren: Jeder Zugriff läuft über request.mandant.run,
// also in einer Transaktion je Anfrage unter RLS.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { berichtBody, eingabeFehler, neueId } from './bericht-eingabe.js';
import {
  ausDatenbank,
  BerichtFehler,
  nichtGefunden,
} from './bericht-fehler.js';
import { auswertungFilter, ladeAuswertung } from './behinderung-auswertung.js';
import { ladeFilterwerte, ladeListe, listenFilter } from './bericht-liste.js';
import { ladeAuswahl, ladeBericht, ladeKopf } from './bericht-lesen.js';
import {
  gibFrei,
  pruefeAenderbar,
  speichereEntwurf,
} from './bericht-schreiben.js';

type MitId = { Params: { id: string } };

function pfadId(id: string): string {
  const r = z.uuid().safeParse(id);
  if (!r.success) throw nichtGefunden();
  return r.data.toLowerCase();
}

export async function berichtRoutes(app: FastifyInstance) {
  app.setErrorHandler((error, _request, reply) => {
    const bekannt =
      error instanceof BerichtFehler ? error : ausDatenbank(error);
    if (bekannt) {
      return reply
        .code(bekannt.code)
        .send({ fehler: bekannt.message, felder: bekannt.felder });
    }
    throw error;
  });

  app.get('/auswahl', (request) => request.mandant!.run(ladeAuswahl));

  app.get('/berichtsfilter', (request) =>
    request.mandant!.run(ladeFilterwerte),
  );

  app.get('/behinderungen', async (request) => {
    const filter = auswertungFilter.safeParse(request.query);
    if (!filter.success) {
      const felder = eingabeFehler(filter.error);
      throw new BerichtFehler(400, felder[0]!.meldung, felder);
    }
    const { rolle, run } = request.mandant!;
    const auswertung = await run((tx) => ladeAuswertung(tx, filter.data));
    // Mitarbeiter sehen per RLS nur eigene Berichte, also auch nur deren Summen.
    return { ...auswertung, nurEigene: rolle === 'mitarbeiter' };
  });

  app.get('/berichte', (request) => {
    const filter = listenFilter.safeParse(request.query);
    if (!filter.success) {
      const felder = eingabeFehler(filter.error);
      throw new BerichtFehler(400, felder[0]!.meldung, felder);
    }
    const { benutzerId, run } = request.mandant!;
    return run((tx) => ladeListe(tx, filter.data, benutzerId));
  });

  app.get<MitId>('/berichte/:id', (request) => {
    const id = pfadId(request.params.id);
    const { benutzerId, run } = request.mandant!;
    return run(async (tx) => {
      const bericht = await ladeBericht(tx, id, benutzerId);
      if (!bericht) throw nichtGefunden();
      return bericht;
    });
  });

  // Anlegen und Ändern in einer Route: Geht die Antwort verloren, sendet der
  // Client dieselbe ID noch einmal, ohne zu wissen, ob es sie schon gibt.
  app.put<MitId>('/berichte/:id', async (request, reply) => {
    const id = neueId.safeParse(request.params.id);
    if (!id.success) {
      throw new BerichtFehler(400, id.error.issues[0]!.message);
    }
    const body = berichtBody.safeParse(request.body);
    const { benutzerId, orgId, run } = request.mandant!;
    const { angelegt, bericht } = await run(async (tx) => {
      const kopf = await ladeKopf(tx, id.data);
      // Vor der Eingabeprüfung: Ein freigegebener Bericht liefert immer 409.
      if (kopf) pruefeAenderbar(kopf, { benutzerId, orgId });
      if (!body.success) {
        const felder = eingabeFehler(body.error);
        throw new BerichtFehler(400, felder[0]!.meldung, felder);
      }
      const { angelegt } = await speichereEntwurf(
        tx,
        id.data,
        body.data,
        kopf,
        { benutzerId, orgId },
      );
      const bericht = await ladeBericht(tx, id.data, benutzerId);
      return { angelegt, bericht };
    });
    return reply.code(angelegt ? 201 : 200).send(bericht);
  });

  app.post<MitId>('/berichte/:id/freigabe', (request) => {
    const id = pfadId(request.params.id);
    const { benutzerId, orgId, run } = request.mandant!;
    return run(async (tx) => {
      const kopf = await ladeKopf(tx, id);
      if (!kopf) throw nichtGefunden();
      // Vor der Sperre: Fremde Berichte darf die Bauleitung nicht sperren (RLS),
      // sie soll trotzdem 409 oder 403 bekommen.
      pruefeAenderbar(kopf, { benutzerId, orgId });
      await gibFrei(tx, id, { benutzerId, orgId });
      return ladeBericht(tx, id, benutzerId);
    });
  });
}
