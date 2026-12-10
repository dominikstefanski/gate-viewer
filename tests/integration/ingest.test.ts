import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { parseJsonLossless } from "@/lib/ingest/lossless-json";
import { processUpload } from "@/lib/ingest/process-upload";
import { fixtureText } from "../support/fixtures";
import { connectTestDb } from "./helpers";

const { db } = connectTestDb();

async function count(table: string): Promise<number> {
  const rows = await db.execute(sql.raw(`select count(*)::int as n from ${table}`));
  return (rows as unknown as { n: number }[])[0]?.n ?? -1;
}

describe("ingest", () => {
  it("stores a run normalised across all six tables", async () => {
    const result = await processUpload(db, fixtureText("bike-shop-v2"));
    expect(result).toMatchObject({
      kind: "stored",
      status: "created",
      runId: "d3657d88b22f",
      trials: 125,
    });

    const doc = JSON.parse(fixtureText("bike-shop-v2"));
    const expectedCalls = doc.trials.reduce(
      (n: number, t: { tool_calls: unknown[] }) => n + t.tool_calls.length,
      0,
    );
    const expectedAssertions = doc.trials.reduce(
      (n: number, t: { assertions: unknown[] }) => n + t.assertions.length,
      0,
    );
    expect(await count("runs")).toBe(1);
    expect(await count("scenarios")).toBe(25);
    expect(await count("trials")).toBe(125);
    expect(await count("tool_calls")).toBe(expectedCalls);
    expect(await count("assertion_results")).toBe(expectedAssertions);
    expect(await count("judge_verdicts")).toBe(125);
  });

  it("derives counts_as_pass that agrees with every scenario summary", async () => {
    await processUpload(db, fixtureText("bike-shop-v2"));
    const rows = await db.execute(sql`
      select s.scenario_id, s.passes, count(*) filter (where t.counts_as_pass)::int as derived
      from scenarios s join trials t using (run_id, scenario_id)
      group by s.scenario_id, s.passes
      having s.passes <> count(*) filter (where t.counts_as_pass)
    `);
    expect(rows).toHaveLength(0);
  });

  it("keeps 64-bit seeds exact and jsonb columns as objects", async () => {
    const raw = fixtureText("bike-shop-v1");
    await processUpload(db, raw);
    const doc = parseJsonLossless(raw) as {
      trials: { scenario_id: string; trial: number; seed: string }[];
    };
    const first = doc.trials[0];
    const rows = (await db.execute(sql`
      select seed::text as seed, json_typeof(transcript) as transcript_type
      from trials where scenario_id = ${first?.scenario_id} and trial_index = ${first?.trial}
    `)) as unknown as { seed: string; transcript_type: string }[];
    expect(rows[0]).toEqual({ seed: String(first?.seed), transcript_type: "array" });
    const argTypes = await db.execute(sql`select distinct jsonb_typeof(args) as t from tool_calls`);
    expect(argTypes).toEqual([{ t: "object" }]);
  });

  it("returns transcripts with the agent's key order intact", async () => {
    await processUpload(db, fixtureText("bike-shop-v2"));
    const rows = (await db.execute(sql`
      select transcript from trials where scenario_id = 'book-brake-happy' and trial_index = 0
    `)) as unknown as { transcript: { tool_calls?: { args: object }[] }[] }[];
    const args = rows[0]?.transcript[7]?.tool_calls?.[0]?.args ?? {};
    expect(Object.keys(args)).toEqual(["customer_id", "service", "slot"]);
  });

  it("is idempotent on run id when the same document is posted again", async () => {
    await processUpload(db, fixtureText("bike-shop-v1"));
    // Same content with the whitespace stripped. (JSON strings cannot hold raw newlines,
    // so removing newline + indentation leaves every value intact.)
    const reformatted = fixtureText("bike-shop-v1").replace(/\n\s*/g, "");
    const again = await processUpload(db, reformatted);
    expect(again).toMatchObject({ kind: "stored", status: "unchanged", runId: "d8651e56f3ac" });
    expect(await count("trials")).toBe(125);
  });

  it("treats a copy whose seeds went through JSON.parse as different content", async () => {
    await processUpload(db, fixtureText("bike-shop-v1"));
    // A lossy round trip rounds 64-bit seeds; that is a different run, not a re-upload.
    const lossy = JSON.stringify(JSON.parse(fixtureText("bike-shop-v1")));
    expect(await processUpload(db, lossy)).toMatchObject({ status: "conflict" });
  });

  it("refuses a different document under an existing run id", async () => {
    await processUpload(db, fixtureText("bike-shop-v1"));
    const doc = JSON.parse(fixtureText("bike-shop-v1"));
    doc.agent.label = "someone-else";
    const result = await processUpload(db, JSON.stringify(doc));
    expect(result).toMatchObject({ kind: "stored", status: "conflict" });
    const label = await db.execute(sql`select agent_label from runs`);
    expect(label).toEqual([{ agent_label: "bike-shop-reference-v1" }]);
  });

  it("handles concurrent uploads of the same run without duplicating or failing", async () => {
    const body = fixtureText("bike-shop-v3");
    const results = await Promise.all([
      processUpload(db, body),
      processUpload(db, body),
      processUpload(db, body),
    ]);
    const statuses = results.map((r) => (r.kind === "stored" ? r.status : r.kind)).sort();
    expect(statuses).toEqual(["created", "unchanged", "unchanged"]);
    expect(await count("trials")).toBe(125);
  });

  it("writes nothing when validation fails", async () => {
    const doc = JSON.parse(fixtureText("bike-shop-v1"));
    doc.trials[10].status = "maybe";
    const result = await processUpload(db, JSON.stringify(doc));
    expect(result.kind).toBe("invalid");
    expect(await count("runs")).toBe(0);
  });

  it("reports malformed JSON separately from schema errors", async () => {
    const result = await processUpload(db, '{"schema_version": "1.0",');
    expect(result.kind).toBe("invalid_json");
  });
});
