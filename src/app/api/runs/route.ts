import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/client";
import { listRuns } from "@/lib/db/queries/runs";
import { processUpload } from "@/lib/ingest/process-upload";

export const dynamic = "force-dynamic";

// The demo runs are ~1 MB for 125 trials; 50 MB leaves room for ~6,000-trial runs.
const MAX_BODY_BYTES = 50 * 1024 * 1024;

const UNIQUE_VIOLATION = "23505";
const FOREIGN_KEY_VIOLATION = "23503";

/** drizzle wraps driver errors in a DrizzleQueryError whose `cause` is the postgres error. */
function constraintViolation(err: unknown): { constraint?: string; detail?: string } | null {
  for (let e: unknown = err, depth = 0; e && typeof e === "object" && depth < 4; depth++) {
    const pg = e as {
      code?: unknown;
      constraint_name?: unknown;
      detail?: unknown;
      cause?: unknown;
    };
    if (pg.code === UNIQUE_VIOLATION || pg.code === FOREIGN_KEY_VIOLATION) {
      return {
        constraint: typeof pg.constraint_name === "string" ? pg.constraint_name : undefined,
        detail: typeof pg.detail === "string" ? pg.detail : undefined,
      };
    }
    e = pg.cause;
  }
  return null;
}

/**
 * POST a results.json body (any content type; curl's --data-binary default is fine).
 *   201 created, 200 already stored with identical content, 409 same run_id with
 *   different content, 400 not JSON, 422 schema errors or a database unique/foreign-key
 *   violation the validation missed, 413 too large.
 */
export async function POST(request: Request) {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "too_large", limit_bytes: MAX_BODY_BYTES }, { status: 413 });
  }
  const body = await request.text();
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "too_large", limit_bytes: MAX_BODY_BYTES }, { status: 413 });
  }

  let result: Awaited<ReturnType<typeof processUpload>>;
  try {
    result = await processUpload(getDb(), body);
  } catch (err) {
    const violation = constraintViolation(err);
    if (!violation) throw err;
    // Backstop: validateResults() should have caught this. The transaction rolled back,
    // so nothing was stored.
    return NextResponse.json(
      {
        error: "constraint_violation",
        message: `the results file violates a uniqueness or reference rule${
          violation.constraint ? ` (${violation.constraint})` : ""
        }${violation.detail ? `: ${violation.detail}` : ""}`,
      },
      { status: 422 },
    );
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
