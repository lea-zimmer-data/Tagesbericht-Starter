import Fastify, { type RouteOptions } from 'fastify';
import { apiRoutes, type ApiDeps } from './auth.js';
import { fehlerFuersLog } from './fehler.js';

export interface AppDeps {
  checkDb: () => Promise<boolean>;
  /** Ohne api nur /health (z. B. im Test ohne Datenbank). */
  api?: ApiDeps;
  /** Meldet jede registrierte Route, für das Sicherungsnetz im Isolationstest. */
  onRoute?: (route: RouteOptions) => void;
}

export function buildApp({ checkDb, api, onRoute }: AppDeps) {
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test' });

  // Vor der ersten Route: Fastify ruft den Hook beim Registrieren sofort auf.
  if (onRoute) app.addHook('onRoute', onRoute);

  // Vor der ersten Route, damit sie für alle gilt. Fastify sendet sonst die
  // Meldung des Fehlers, bei Datenbankfehlern samt SQL und Parametern.
  app.setErrorHandler((error, request, reply) => {
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status >= 400 && status < 500) {
      return reply.code(status).send({ fehler: 'Anfrage ist ungültig' });
    }
    request.log.error(fehlerFuersLog(error), 'Unerwarteter Fehler');
    return reply.code(500).send({ fehler: 'Fehler im Server' });
  });

  app.get('/health', async (_request, reply) => {
    const datenbank = await checkDb();
    return reply
      .code(datenbank ? 200 : 503)
      .send({ status: datenbank ? 'ok' : 'fehler', datenbank });
  });

  if (api) {
    app.register(apiRoutes, { prefix: '/api', ...api });
  }

  return app;
}
