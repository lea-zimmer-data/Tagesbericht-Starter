import { DrizzleQueryError } from 'drizzle-orm';

/**
 * Angaben zu einem unerwarteten Fehler für das Protokoll. Bei Datenbankfehlern
 * bleiben Parameter und Zeileninhalte (params, detail) weg: Sie können
 * Passwort-Hashes und Berichtsinhalte enthalten. Auch Meldung und Stack von
 * Drizzle enthalten die Parameter.
 */
export function fehlerFuersLog(error: unknown): Record<string, unknown> {
  if (error instanceof DrizzleQueryError) {
    const cause = (error.cause ?? {}) as Record<string, unknown>;
    return {
      art: 'datenbank',
      sql: error.query,
      code: cause.code,
      tabelle: cause.table_name,
      constraint: cause.constraint_name,
    };
  }
  return error instanceof Error
    ? { art: error.name, meldung: error.message, stack: error.stack }
    : { art: typeof error };
}
