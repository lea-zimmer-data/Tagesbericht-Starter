// Rollenprüfung in der Anwendung (Anforderung, Abschnitt 3). Die Datenbank
// erzwingt dieselbe Regel zusätzlich per Policy (R-3.1, Migration 0006).
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Rolle } from './schema.js';

/** Als preHandler nach requireSession verwenden. */
export function requireRole(rolle: Rolle) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.mandant?.rolle !== rolle) {
      return reply.code(403).send({ fehler: 'Keine Berechtigung' });
    }
  };
}
