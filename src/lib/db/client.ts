import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;

export function createDb(url: string, options: { max?: number } = {}) {
  const client = postgres(url, {
    max: options.max ?? 10,
    // jsonb columns hold agent output; keep Postgres notices out of the server log.
    onnotice: () => {},
  });
  return { db: drizzle(client, { schema }), client };
}

// One pool per server process. Next's dev server re-evaluates modules on every edit, so
// the pool is parked on globalThis instead of a module-level variable.
const globalForDb = globalThis as unknown as { gateViewerDb?: ReturnType<typeof createDb> };

export function getDb(): Db {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");
  globalForDb.gateViewerDb ??= createDb(url);
  return globalForDb.gateViewerDb.db;
}
