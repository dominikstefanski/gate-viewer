import { sql } from "drizzle-orm";
import { afterAll, beforeEach } from "vitest";
import { createDb } from "@/lib/db/client";
import { loadDotEnv, testDatabaseUrl } from "../support/database";

/** One pool per test file, emptied before every test. */
export function connectTestDb() {
  if (!process.env.TEST_DATABASE_URL) loadDotEnv();
  const handle = createDb(testDatabaseUrl("TEST_DATABASE_URL"), { max: 4 });
  beforeEach(async () => {
    await handle.db.execute(sql`truncate runs cascade`);
  });
  afterAll(async () => {
    await handle.client.end();
  });
  return handle;
}
