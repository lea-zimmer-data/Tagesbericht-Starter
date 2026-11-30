export type Rolle = 'bauleitung' | 'mitarbeiter';

export const rolleLabels: Record<Rolle, string> = {
  bauleitung: 'Bauleitung',
  mitarbeiter: 'Mitarbeiter',
};

// NF-4: Bedienelemente mindestens 48 px hoch.
export const control = { minHeight: 48, fontSize: '1rem' };
