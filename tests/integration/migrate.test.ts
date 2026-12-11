import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";
import { runMigrations } from "@/lib/db/migrate";
import { loadDotEnv, testDatabaseUrl } from "../support/database";

if (!process.env.TEST_DATABASE_URL) loadDotEnv();
const NAME = "gate_viewer_migrate_race";
const url = new URL(testDatabaseUrl("TEST_DATABASE_URL"));
const adminUrl = new URL(url);
adminUrl.pathname = "/postgres";
const raceUrl = new URL(url);
raceUrl.pathname = `/${NAME}`;
const admin = postgres(adminUrl.toString(), { max: 1, onnotice: () => {} });

afterAll(async () => {
  await admin.unsafe(`drop database if exists ${NAME} with (force)`);
  await admin.end();
});

describe("runMigrations", () => {
  it("survives several containers starting at once against an empty database", async () => {
    await admin.unsafe(`drop database if exists ${NAME} with (force)`);
    await admin.unsafe(`create database ${NAME}`);
    const starts = Array.from({ length: 4 }, () => runMigrations(raceUrl.toString()));
    await expect(Promise.all(starts)).resolves.toBeDefined();

    const db = postgres(raceUrl.toString(), { max: 1, onnotice: () => {} });
    const [row] = await db`select count(*)::int as n from drizzle.__drizzle_migrations`;
    await db.end();
    expect(row?.n).toBe(2);
  });
});
