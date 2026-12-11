import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/runs/route";
import * as resultsSchema from "@/lib/ingest/results-schema";
import { fixtureText } from "../support/fixtures";
import { connectTestDb } from "./helpers";

const { db } = connectTestDb();

vi.mock("@/lib/db/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/client")>()),
  getDb: () => db,
}));

vi.mock("@/lib/ingest/results-schema", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ingest/results-schema")>();
  return { ...actual, validateResults: vi.fn(actual.validateResults) };
});

function post(body: string) {
  return POST(new Request("http://localhost/api/runs", { method: "POST", body }));
}

async function runCount(): Promise<number> {
  const rows = await db.execute(sql`select count(*)::int as n from runs`);
  return (rows as unknown as { n: number }[])[0]?.n ?? -1;
}

beforeEach(() => {
  vi.mocked(resultsSchema.validateResults).mockClear();
});

describe("POST /api/runs", () => {
  it("returns 201 for a valid run", async () => {
    const res = await post(fixtureText("bike-shop-v1"));
    expect(res.status).toBe(201);
  });

  it("returns 422 with a path when a trial repeats a tool call index", async () => {
    const doc = JSON.parse(fixtureText("bike-shop-v1"));
    const i = doc.trials.findIndex((t: { tool_calls: unknown[] }) => t.tool_calls.length >= 2);
    doc.trials[i].tool_calls[1].index = doc.trials[i].tool_calls[0].index;
    const res = await post(JSON.stringify(doc));
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toBe("invalid_results");
    expect(body.issues).toContainEqual({
      path: `trials[${i}].tool_calls[1].index`,
      message: expect.stringContaining("duplicate tool call index"),
    });
    expect(await runCount()).toBe(0);
  });

  it("maps a database unique violation that validation missed to 422, not 500", async () => {
    const actual = await vi.importActual<typeof import("@/lib/ingest/results-schema")>(
      "@/lib/ingest/results-schema",
    );
    const ok = actual.validateResults(
      (await import("@/lib/ingest/lossless-json")).parseJsonLossless(fixtureText("bike-shop-v1")),
    );
    if (!ok.ok) throw new Error("fixture should validate");
    const trial = ok.run.trials.find((t) => t.tool_calls.length >= 2);
    if (!trial) throw new Error("fixture needs a trial with two tool calls");
    // Simulate validation missing the duplicate, so the insert hits the primary key.
    // biome-ignore lint/style/noNonNullAssertion: length checked above
    trial.tool_calls[1]!.index = trial.tool_calls[0]!.index;
    vi.mocked(resultsSchema.validateResults).mockReturnValueOnce(ok);

    const res = await post(fixtureText("bike-shop-v1"));
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toBe("constraint_violation");
    expect(body.message).toContain("tool_calls_trial_id_call_index_pk");
    expect(await runCount()).toBe(0);
  });

  it("refuses a declared oversized body with 413 without reading it", async () => {
    const res = await POST(
      new Request("http://localhost/api/runs", {
        method: "POST",
        headers: { "content-length": String(51 * 1024 * 1024) },
        body: "{}",
      }),
    );
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: "too_large", limit_bytes: 50 * 1024 * 1024 });
  });

  it("stops reading a chunked body once it passes the limit", async () => {
    const chunk = new Uint8Array(1024 * 1024).fill(0x20);
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled > 200) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const res = await POST(
      new Request("http://localhost/api/runs", {
        method: "POST",
        body: stream,
        duplex: "half",
      } as RequestInit),
    );
    expect(res.status).toBe(413);
    // 50 MB plus one chunk, plus whatever the stream queued ahead of the reader.
    expect(pulled).toBeLessThan(60);
  });

  it("returns 422, not 500, for a string Postgres cannot store", async () => {
    const doc = JSON.parse(fixtureText("bike-shop-v1"));
    doc.agent.label = "agent\u0000v1";
    const res = await post(JSON.stringify(doc));
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBe("invalid_data");
    expect(await runCount()).toBe(0);
  });

  it("answers an unexpected failure with a bare 500 that leaks no stack", async () => {
    vi.mocked(resultsSchema.validateResults).mockImplementationOnce(() => {
      throw new Error("boom at /secret/path.ts:1");
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await post(fixtureText("bike-shop-v1"));
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(await res.text()).toBe('{"error":"internal_error"}');
  });
});
