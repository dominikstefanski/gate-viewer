import path from "node:path";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb } from "./client";

/** Applies the SQL files in ./drizzle that have not run yet. Safe to call repeatedly. */
export async function runMigrations(
  url: string,
  migrationsFolder = path.join(process.cwd(), "drizzle"),
) {
  const { db, client } = createDb(url, { max: 1 });
  try {
    await migrate(db, { migrationsFolder });
  } finally {
    await client.end();
  }
}
