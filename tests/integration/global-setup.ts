import { loadDotEnv, prepareDatabase, testDatabaseUrl } from "../support/database";

export default async function setup() {
  loadDotEnv();
  await prepareDatabase(testDatabaseUrl("TEST_DATABASE_URL"));
}
