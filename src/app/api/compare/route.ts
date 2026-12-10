import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/client";
import { compareRuns } from "@/lib/db/queries/compare";
import { getRun } from "@/lib/db/queries/runs";

export const dynamic = "force-dynamic";

/** GET /api/compare?base=<run_id>&cand=<run_id>: the compare page's data, for CI scripts. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const base = params.get("base");
  const cand = params.get("cand");
  if (!base || !cand) {
    return NextResponse.json(
      { error: "base and cand query parameters are required" },
      { status: 400 },
    );
  }
  const db = getDb();
  const [baseRun, candRun] = await Promise.all([getRun(db, base), getRun(db, cand)]);
  const missing = [!baseRun && base, !candRun && cand].filter(Boolean);
  if (missing.length > 0) {
    return NextResponse.json({ error: "unknown_run", runs: missing }, { status: 404 });
  }
  const scenarios = await compareRuns(db, base, cand);
  return NextResponse.json({ base: baseRun, cand: candRun, scenarios });
}
