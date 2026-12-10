import postgres from "postgres";
import { runMigrations } from "@/lib/db/migrate";

/** Creates the database named in `url` if it does not exist, then applies migrations. */
export async function prepareDatabase(url: string): Promise<void> {
  const target = new URL(url);
  const name = target.pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`refusing to create database "${name}"`);
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const sql = postgres(admin.toString(), { max: 1, onnotice: () => {} });
  try {
    const exists = await sql`select 1 from pg_database where datname = ${name}`;
    if (exists.length === 0) await sql.unsafe(`create database ${name}`);
  } finally {
    await sql.end();
  }
  await runMigrations(url);
}

export function testDatabaseUrl(variable: "TEST_DATABASE_URL" | "E2E_DATABASE_URL"): string {
  const url = process.env[variable];
  if (!url) throw new Error(`${variable} is not set (see .env.example)`);
  return url;
}

/** Loads .env when present; CI sets the variables directly. */
export function loadDotEnv(): void {
  try {
    process.loadEnvFile(".env");
  } catch {
    // no .env file
  }
}
