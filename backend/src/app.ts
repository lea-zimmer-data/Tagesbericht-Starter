import Fastify, { type RouteOptions } from 'fastify';
import { apiRoutes, type ApiDeps } from './auth.js';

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
