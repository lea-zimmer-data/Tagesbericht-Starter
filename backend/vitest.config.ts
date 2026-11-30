import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Lokal kommen die Datenbank-URLs aus ../.env, in der CI aus der Umgebung.
// Bereits gesetzte Variablen werden nicht überschrieben.
const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig({
  test: {
    // Zeitmessungen laufen allein, nach allen anderen Dateien: Deren Last
    // (Argon2, parallele Datenbanktests) gehört nicht in die Messung.
    projects: [
      {
        test: {
          name: 'tests',
          include: ['src/**/*.test.ts'],
          exclude: ['src/**/*.perf.db.test.ts'],
          sequence: { groupOrder: 0 },
        },
      },
      {
        test: {
          name: 'leistung',
          include: ['src/**/*.perf.db.test.ts'],
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});
