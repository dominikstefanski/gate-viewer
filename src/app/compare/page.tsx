import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CompareBody } from "@/components/compare-body";
import { ComparePicker } from "@/components/compare-picker";
import { NoRuns } from "@/components/no-runs";
import { RunSide } from "@/components/run-side";
import { TableSkeleton } from "@/components/table-skeleton";
import { getDb } from "@/lib/db/client";
import { getRun, listRuns } from "@/lib/db/queries/runs";
import { compareHref } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Compare" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function ComparePage({ searchParams }: Props) {
  const sp = await searchParams;
  const db = getDb();
  const runs = await listRuns(db);
  if (runs.length === 0) return <NoRuns />;

  const baseId = first(sp.base);
  const candId = first(sp.cand);
  const picker = (
    <div className="toolbar">
      <ComparePicker
        runs={runs}
        base={baseId ?? runs[1]?.id ?? runs[0]?.id}
        cand={candId ?? runs[0]?.id}
      />
    </div>
  );

  if (!baseId || !candId) {
    return (
      <>
        <div className="page-head">
          <h1>Compare two runs</h1>
          <p className="muted small">Pick a base run and a candidate.</p>
        </div>
        {picker}
        {runs.length < 2 && <p className="note">Upload a second run to compare.</p>}
      </>
    );
  }

  const [baseRun, candRun] = await Promise.all([getRun(db, baseId), getRun(db, candId)]);
  if (!baseRun || !candRun) {
    return (
      <>
        <div className="page-head">
          <h1>Compare two runs</h1>
        </div>
        {picker}
        <p className="note note--fail">
          Unknown run id: {[!baseRun && baseId, !candRun && candId].filter(Boolean).join(", ")}.
        </p>
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <h1>
          {baseRun.agentLabel} <span className="arrow">→</span> {candRun.agentLabel}
        </h1>
        <p className="small">
          <Link href={compareHref(candRun.id, baseRun.id)}>Swap base and candidate</Link>
        </p>
      </div>
      <div className="vs">
        <RunSide label="Base" run={baseRun} />
        <RunSide label="Candidate" run={candRun} />
      </div>
      {baseRun.id === candRun.id && <p className="note">Base and candidate are the same run.</p>}

      <Suspense fallback={<TableSkeleton title={false} />}>
        <CompareBody baseRun={baseRun} candRun={candRun} />
      </Suspense>
      <div className="section">{picker}</div>
    </>
  );
}
