import path from "node:path";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb } from "./client";

// Arbitrary, fixed key for pg_advisory_lock; only gate-viewer's migrator takes it.
const MIGRATION_LOCK = 7_461_002_211;

/**
 * Applies the SQL files in ./drizzle that have not run yet. Safe to call repeatedly and
 * from several processes at once: drizzle's migrator takes no lock of its own, so two
 * containers starting together both tried to create its bookkeeping schema and one
 * crashed. A session advisory lock makes the second wait, then find nothing to do.
 */
export async function runMigrations(
  url: string,
  migrationsFolder = path.join(process.cwd(), "drizzle"),
) {
  // max: 1 keeps the lock, the migration and the unlock on the same session.
  const { db, client } = createDb(url, { max: 1 });
  try {
    await db.execute(sql`select pg_advisory_lock(${MIGRATION_LOCK})`);
    await migrate(db, { migrationsFolder });
    await db.execute(sql`select pg_advisory_unlock(${MIGRATION_LOCK})`);
  } finally {
    await client.end();
  }
}
