import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { z } from 'zod';
import { parseEnv, postgresUrl } from './config.js';
import { createDb } from './db.js';

// Migrationen laufen als Migrationsrolle (Eigentümerin der Tabellen).
const env = parseEnv(
  z.object({ DATABASE_MIGRATION_URL: postgresUrl('DATABASE_MIGRATION_URL') }),
);
// Ohne Hinweise: Bei wiederholtem Lauf meldet PostgreSQL „already exists,
// skipping“ als langen Block, der wie ein Fehler aussieht.
const { db, close } = createDb(env.DATABASE_MIGRATION_URL, {
  hinweiseStumm: true,
});

try {
  await migrate(db, { migrationsFolder: './drizzle' });
  console.log('Migrationen angewendet.');
} finally {
  await close();
}
