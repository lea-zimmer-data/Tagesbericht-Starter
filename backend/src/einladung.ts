// Nutzer einladen und Einladung einlösen (F-02). Kein E-Mail-Versand: Der
// Klartext-Token steht nur einmal in der Antwort, in der Datenbank nur sein Hash.
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ApiDeps } from './auth.js';
import { requireRole } from './berechtigung.js';
import { withOrg } from './db.js';
import { hashPassword } from './password.js';
import { benutzer, einladung, rolle } from './schema.js';

export const EINLADUNG_TAGE = 7;

// Eine Meldung für unbekannt, abgelaufen, eingelöst, fremde Sitzung und
// vergebene E-Mail: Die Antwort verrät nicht, welcher Fall vorliegt.
const FEHLER_EINLADUNG = { fehler: 'Einladung ist nicht gültig' };

const einladenBody = z.object({
  email: z.string().trim().max(320).pipe(z.email()),
  rolle: z.enum(rolle.enumValues),
});

const einloesenBody = z.object({
  token: z.string().min(1).max(256),
  // Ohne Steuerzeichen: PostgreSQL lehnt z. B. NUL in text ab.
  name: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^\P{Cc}+$/u),
  passwort: z.string().min(12).max(1024),
});

// Nur Form der Eingabe, vor jeder Prüfung der Einladung: Die Meldung hängt nicht
// davon ab, ob es den Token gibt.
function eingabeFehler(error: z.ZodError) {
  const felder = new Set(error.issues.map((issue) => issue.path[0]));
  if (felder.has('name')) {
    return { fehler: 'Name angeben (höchstens 200 Zeichen)' };
  }
  if (felder.has('passwort')) {
    return { fehler: 'Passwort mit mindestens 12 Zeichen angeben' };
  }
  return FEHLER_EINLADUNG;
}

// Der Token hat 256 Bit Zufall. Ein schneller Hash genügt deshalb, und die Suche
// über token_hash bleibt möglich.
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// Drizzle verpackt den Datenbankfehler in cause.
function istEmailVergeben(error: unknown): boolean {
  const cause = (error as { cause?: unknown }).cause as
    { code?: string; constraint_name?: string } | undefined;
  return (
    cause?.code === '23505' && cause.constraint_name === 'benutzer_email_unique'
  );
}

/** Nur in einem Bereich mit requireSession registrieren. */
export function einladenRoute(app: FastifyInstance, deps: ApiDeps) {
  const now = deps.now ?? (() => new Date());

  app.post(
    '/einladungen',
    { preHandler: requireRole('bauleitung') },
    async (request, reply) => {
      const body = einladenBody.safeParse(request.body);
      if (!body.success) {
        return reply
          .code(400)
          .send({ fehler: 'Gültige E-Mail und Rolle angeben' });
      }
      const { orgId, run } = request.mandant!;
      const token = randomBytes(32).toString('base64url');
      const gueltigBis = new Date(
        now().getTime() + EINLADUNG_TAGE * 24 * 3600 * 1000,
      );
      await run((tx) =>
        tx.insert(einladung).values({
          orgId,
          ...body.data,
          tokenHash: hashToken(token),
          gueltigBis,
        }),
      );
      return reply.code(201).send({ ...body.data, gueltigBis, token });
    },
  );
}

/** Ohne Sitzung: Die Organisation ergibt sich aus der Einladung. */
export function einloesenRoute(app: FastifyInstance, deps: ApiDeps) {
  const now = deps.now ?? (() => new Date());

  app.post('/einladungen/einloesen', async (request, reply) => {
    const body = einloesenBody.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send(eingabeFehler(body.error));
    }
    const tokenHash = hashToken(body.data.token);
    // Immer zuerst hashen, damit die Antwortzeit die Fälle nicht trennt.
    const passwortHash = await hashPassword(body.data.passwort);

    const [treffer] = await deps.db.execute<{ org_id: string | null }>(
      sql`select einladung_organisation(${tokenHash}) as org_id`,
    );
    const orgId = treffer?.org_id;
    const sitzungOrgId = request.session.get('orgId');
    if (!orgId || (sitzungOrgId && sitzungOrgId !== orgId)) {
      return reply.code(400).send(FEHLER_EINLADUNG);
    }

    try {
      const email = await withOrg(deps.db, orgId, async (tx) => {
        const zeitpunkt = now();
        // Prüfen und Markieren in einem Schritt: Von zwei gleichzeitigen
        // Versuchen trifft nur einer die Zeile.
        const [offen] = await tx
          .update(einladung)
          .set({ eingeloestAm: zeitpunkt })
          .where(
            and(
              eq(einladung.tokenHash, tokenHash),
              isNull(einladung.eingeloestAm),
              gt(einladung.gueltigBis, zeitpunkt),
            ),
          )
          .returning();
        if (!offen) return null;
        // Schlägt das Anlegen fehl, rollt die Transaktion auch die Markierung
        // zurück.
        await tx.insert(benutzer).values({
          orgId,
          email: offen.email,
          name: body.data.name,
          rolle: offen.rolle,
          passwortHash,
        });
        return offen.email;
      });
      if (!email) return reply.code(400).send(FEHLER_EINLADUNG);
      return reply.code(201).send({ email });
    } catch (error) {
      if (istEmailVergeben(error)) {
        return reply.code(400).send(FEHLER_EINLADUNG);
      }
      throw error;
    }
  });
}
