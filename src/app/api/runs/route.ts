import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/client";
import { listRuns } from "@/lib/db/queries/runs";
import { processUpload } from "@/lib/ingest/process-upload";
import { readBodyLimited } from "@/lib/ingest/read-body";

export const dynamic = "force-dynamic";

// The demo runs are ~1 MB for 125 trials; 50 MB leaves room for ~6,000-trial runs.
const MAX_BODY_BYTES = 50 * 1024 * 1024;

type DbRejection = { error: "constraint_violation" | "invalid_data"; message: string };

/**
 * drizzle wraps driver errors in a DrizzleQueryError whose `cause` is the postgres error.
 * Class 23 (unique or foreign key) means validation missed a duplicate. Class 22 (data
 * exception) means a value Postgres cannot store, such as a \u0000 in a string.
 */
function databaseRejection(err: unknown): DbRejection | null {
  for (let e: unknown = err, depth = 0; e && typeof e === "object" && depth < 4; depth++) {
    const pg = e as {
      code?: unknown;
      constraint_name?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    if (pg.code === "23505" || pg.code === "23503") {
      const name = typeof pg.constraint_name === "string" ? ` (${pg.constraint_name})` : "";
      return {
        error: "constraint_violation",
        message: `the results file violates a uniqueness or reference rule${name}`,
      };
    }
    if (typeof pg.code === "string" && pg.code.startsWith("22")) {
      return {
        error: "invalid_data",
        message: `a value in the results file cannot be stored: ${String(pg.message)}`,
      };
    }
    e = pg.cause;
  }
  return null;
}

/**
 * POST a results.json body (any content type; curl's --data-binary default is fine).
 *   201 created, 200 already stored with identical content, 409 same run_id with
 *   different content, 400 not JSON, 422 schema errors or a value the database refused,
 *   413 over 50 MB, 500 anything else (logged, not echoed).
 */
export async function POST(request: Request) {
  const body = await readBodyLimited(request, MAX_BODY_BYTES);
  if (!body.ok) {
    return NextResponse.json({ error: "too_large", limit_bytes: MAX_BODY_BYTES }, { status: 413 });
  }

  let result: Awaited<ReturnType<typeof processUpload>>;
  try {
    result = await processUpload(getDb(), body.text);
  } catch (err) {
    // The transaction rolled back in every case below, so nothing was stored.
    const rejection = databaseRejection(err);
    if (rejection) return NextResponse.json(rejection, { status: 422 });
    console.error("POST /api/runs failed", err);
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
  switch (result.kind) {
    case "invalid_json":
      return NextResponse.json({ error: "invalid_json", message: result.message }, { status: 400 });
    case "invalid":
      return NextResponse.json(
        { error: "invalid_results", issues: result.errors },
        { status: 422 },
      );
    case "stored": {
      const url = `/runs/${encodeURIComponent(result.runId)}`;
      if (result.status === "conflict") {
        return NextResponse.json(
          {
            error: "run_id_conflict",
            message: `run ${result.runId} is already stored with different content`,
            url,
          },
          { status: 409 },
        );
      }
      return NextResponse.json(
        { status: result.status, run_id: result.runId, url, warnings: result.warnings },
        { status: result.status === "created" ? 201 : 200 },
      );
    }
  }
}

export async function GET() {
  const runs = await listRuns(getDb());
  return NextResponse.json({ runs });
}
