import type { Feldfehler } from './bericht-eingabe.js';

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

export const keineBerechtigung = () =>
  new BerichtFehler(403, 'Nur der Erfasser darf den Bericht bearbeiten');

export const gesperrt = () =>
  new BerichtFehler(
    409,
    'Der Bericht ist freigegeben und kann nicht mehr geändert werden',
  );

/**
 * Letzte Sicherung hinter den Prüfungen der API: Fehler der Datenbank, die
 * der Nutzer verursacht hat. Drizzle verpackt sie in cause.
 */
export function ausDatenbank(error: unknown): BerichtFehler | undefined {
  const code = ((error as { cause?: unknown }).cause as { code?: string })
    ?.code;
  if (code === 'TB001') return gesperrt();
  // Prüfregel oder Fremdschlüssel verletzt.
  if (code === '23514' || code === '23503') {
    return new BerichtFehler(400, 'Eingaben sind ungültig');
  }
  return undefined;
}
