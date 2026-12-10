/**
 * Runs once when the Next.js server starts. The Docker image sets
 * GATE_VIEWER_MIGRATE_ON_START=1 so a fresh container brings its schema up to date
 * before serving; local development migrates explicitly with `pnpm db:migrate`.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.GATE_VIEWER_MIGRATE_ON_START !== "1") return;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("GATE_VIEWER_MIGRATE_ON_START is set but DATABASE_URL is not");
  const { runMigrations } = await import("./lib/db/migrate");
  await runMigrations(url);
  console.log("gate-viewer: migrations applied");
}
