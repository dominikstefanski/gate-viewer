import postgres from "postgres";
import { loadDotEnv, prepareDatabase, testDatabaseUrl } from "../support/database";

/** Fresh, migrated, empty database; the test itself loads the runs through the API. */
export default async function globalSetup() {
  loadDotEnv();
  const url = testDatabaseUrl("E2E_DATABASE_URL");
  await prepareDatabase(url);
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  await sql`truncate runs cascade`;
  await sql.end();
}
