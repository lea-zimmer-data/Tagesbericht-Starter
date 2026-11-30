// Lesende Abfragen zum Tagesbericht. Zeilen immer über die Sichten
// bericht_*_aktiv: Entfernte Zeilen erscheinen nicht (R-5.5).
import { asc, eq } from 'drizzle-orm';
import type { Tx } from './db.js';
import {
  benutzer,
  berichtBehinderungAktiv,
  berichtGeraetAktiv,
  berichtMaterialAktiv,
  berichtStundeAktiv,
  geraet,
  mitarbeiter,
  projekt,
  tagesbericht,
} from './schema.js';

/** Nur, was für neue Berichte gewählt werden darf (F-03, F-04). */
export async function ladeAuswahl(tx: Tx) {
  return {
    projekte: await tx
      .select({ id: projekt.id, nummer: projekt.nummer, name: projekt.name })
      .from(projekt)
      .where(eq(projekt.status, 'aktiv'))
      .orderBy(asc(projekt.nummer), asc(projekt.id)),
    mitarbeiter: await tx
      .select({ id: mitarbeiter.id, name: mitarbeiter.name })
      .from(mitarbeiter)
      .where(eq(mitarbeiter.aktiv, true))
      .orderBy(asc(mitarbeiter.name), asc(mitarbeiter.id)),
    geraete: await tx
      .select({
        id: geraet.id,
        kennung: geraet.kennung,
        bezeichnung: geraet.bezeichnung,
      })
      .from(geraet)
      .where(eq(geraet.aktiv, true))
      .orderBy(asc(geraet.kennung), asc(geraet.id)),
  };
}

/**
 * Kopf eines Berichts oder undefined. RLS liefert Mitarbeitern nur eigene
 * Berichte, der Bauleitung alle der Organisation.
 */
export async function ladeKopf(tx: Tx, id: string) {
  const [kopf] = await tx
    .select()
    .from(tagesbericht)
    .where(eq(tagesbericht.id, id));
  return kopf;
}

const zahl = (wert: string | null) => (wert === null ? null : Number(wert));

/** Vollständiger Bericht für die Anzeige oder undefined. */
export async function ladeBericht(tx: Tx, id: string, benutzerId: string) {
  const [zeile] = await tx
    .select({ kopf: tagesbericht, projekt, erfasser: benutzer.name })
    .from(tagesbericht)
    .innerJoin(projekt, eq(projekt.id, tagesbericht.projektId))
    .innerJoin(benutzer, eq(benutzer.id, tagesbericht.erfasstVon))
    .where(eq(tagesbericht.id, id));
  if (!zeile) return undefined;
  const { kopf } = zeile;

  const stunden = await tx
    .select({
      id: berichtStundeAktiv.id,
      mitarbeiterId: berichtStundeAktiv.mitarbeiterId,
      mitarbeiterName: mitarbeiter.name,
      waehlbar: mitarbeiter.aktiv,
      taetigkeit: berichtStundeAktiv.taetigkeit,
      stunden: berichtStundeAktiv.stunden,
      zuschlagArt: berichtStundeAktiv.zuschlagArt,
    })
    .from(berichtStundeAktiv)
    .innerJoin(
      mitarbeiter,
      eq(mitarbeiter.id, berichtStundeAktiv.mitarbeiterId),
    )
    .where(eq(berichtStundeAktiv.tagesberichtId, id))
    .orderBy(asc(berichtStundeAktiv.id));
  const geraete = await tx
    .select({
      id: berichtGeraetAktiv.id,
      geraetId: berichtGeraetAktiv.geraetId,
      geraetName: geraet.bezeichnung,
      waehlbar: geraet.aktiv,
      stunden: berichtGeraetAktiv.stunden,
    })
    .from(berichtGeraetAktiv)
    .innerJoin(geraet, eq(geraet.id, berichtGeraetAktiv.geraetId))
    .where(eq(berichtGeraetAktiv.tagesberichtId, id))
    .orderBy(asc(berichtGeraetAktiv.id));
  const material = await tx
    .select({
      id: berichtMaterialAktiv.id,
      bezeichnung: berichtMaterialAktiv.bezeichnung,
      menge: berichtMaterialAktiv.menge,
      einheit: berichtMaterialAktiv.einheit,
    })
    .from(berichtMaterialAktiv)
    .where(eq(berichtMaterialAktiv.tagesberichtId, id))
    .orderBy(asc(berichtMaterialAktiv.id));
  const behinderungen = await tx
    .select({
      id: berichtBehinderungAktiv.id,
      art: berichtBehinderungAktiv.art,
      ausfallstunden: berichtBehinderungAktiv.ausfallstunden,
      betroffenePersonen: berichtBehinderungAktiv.betroffenePersonen,
      beschreibung: berichtBehinderungAktiv.beschreibung,
    })
    .from(berichtBehinderungAktiv)
    .where(eq(berichtBehinderungAktiv.tagesberichtId, id))
    .orderBy(asc(berichtBehinderungAktiv.id));

  return {
    id: kopf.id,
    status: kopf.status,
    eigener: kopf.erfasstVon === benutzerId,
    erfasstVon: zeile.erfasser,
    freigegebenAm: kopf.freigegebenAm,
    projektId: kopf.projektId,
    projekt: {
      nummer: zeile.projekt.nummer,
      name: zeile.projekt.name,
      waehlbar: zeile.projekt.status === 'aktiv',
    },
    berichtsdatum: kopf.berichtsdatum,
    wetterText: kopf.wetterText,
    temperaturC: zahl(kopf.temperaturC),
    bemerkung: kopf.bemerkung,
    vorkommnisse: kopf.vorkommnisse,
    stunden: stunden.map((z) => ({ ...z, stunden: Number(z.stunden) })),
    geraete: geraete.map((z) => ({ ...z, stunden: Number(z.stunden) })),
    material: material.map((z) => ({ ...z, menge: Number(z.menge) })),
    behinderungen: behinderungen.map((z) => ({
      ...z,
      ausfallstunden: Number(z.ausfallstunden),
    })),
  };
}
