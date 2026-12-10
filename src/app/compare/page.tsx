import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ComparePicker } from "@/components/compare-picker";
import { NoRuns } from "@/components/no-runs";
import { RunSide } from "@/components/run-side";
import { TableSkeleton } from "@/components/table-skeleton";
import { CLASS_LABEL, COMPARE_CLASSES, type CompareClass } from "@/lib/compare/classify";
import { getDb } from "@/lib/db/client";
import { type ComparedScenario, compareRuns } from "@/lib/db/queries/compare";
import { getRun, listRuns, type RunSummary } from "@/lib/db/queries/runs";
import { compareHref, compareScenarioHref, scenarioHref } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Compare" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const CLASS_HELP: Record<CompareClass, string> = {
  regressed: "passed the gate in the base run, fails it in the candidate",
  fixed: "failed in the base run, passes in the candidate",
  still_failing: "fails the gate in both runs",
  added: "only in the candidate run",
  removed: "only in the base run",
  still_passing: "passes the gate in both runs",
};

function Rate({ passes, trials }: { passes: number | null; trials: number | null }) {
  if (passes === null || trials === null) return <span className="muted">absent</span>;
  return (
    <span>
      {passes}/{trials}
    </span>
  );
}

function ScenarioRows({
  rows,
  base,
  cand,
}: {
  rows: ComparedScenario[];
  base: string;
  cand: string;
}) {
  return (
    <div className="table-wrap">
      <table className="data">
        <thead>
          <tr>
            <th scope="col">Scenario</th>
            <th scope="col" className="num">
              Base
            </th>
            <th scope="col" className="num">
              Candidate
            </th>
            <th scope="col">Where they part</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const sideId = r.cls === "removed" ? base : cand;
            return (
              <tr key={r.scenarioId} className={r.cls === "removed" ? "is-removed" : undefined}>
                <td>
                  <Link href={scenarioHref(sideId, r.scenarioId)} className="row-title">
                    {r.scenarioId}
                  </Link>
                </td>
                <td className="num">
                  <Rate passes={r.basePasses} trials={r.baseTrials} />
                </td>
                <td className="num">
                  <Rate passes={r.candPasses} trials={r.candTrials} />
                </td>
                <td className="small">
                  {r.cls === "regressed" ? (
                    <Link href={compareScenarioHref(base, cand, r.scenarioId)}>
                      {r.firstDiffCall === null
                        ? r.candTrial === null
                          ? "no failing trial; compare runs"
                          : "same tool calls; side by side"
                        : r.diffBaseName === r.diffCandName
                          ? r.diffBaseTurn !== r.diffCandTurn
                            ? `call #${r.firstDiffCall}: ${r.diffCandName} in turn ${r.diffCandTurn}, base waited until turn ${r.diffBaseTurn}`
                            : `call #${r.firstDiffCall}: ${r.diffCandName} with different arguments`
                          : `call #${r.firstDiffCall}: ${r.diffBaseName ?? "nothing"} → ${r.diffCandName ?? "nothing"}`}
                    </Link>
                  ) : r.cls === "fixed" || r.cls === "still_failing" ? (
                    <Link href={compareScenarioHref(base, cand, r.scenarioId)}>side by side</Link>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The comparison itself, streamed behind a skeleton while the run headers render. */
async function CompareBody({ baseRun, candRun }: { baseRun: RunSummary; candRun: RunSummary }) {
  const rows = await compareRuns(getDb(), baseRun.id, candRun.id);
  const byClass = new Map<CompareClass, ComparedScenario[]>(COMPARE_CLASSES.map((c) => [c, []]));
  for (const r of rows) byClass.get(r.cls)?.push(r);

  return (
    <>
      <nav className="class-index" aria-label="Scenario classes">
        {COMPARE_CLASSES.map((c) => {
          const n = byClass.get(c)?.length ?? 0;
          return n > 0 ? (
            <a key={c} href={`#${c}`}>
              <span className="count">{n}</span>
              <span className={`cls cls--${c}`}>{CLASS_LABEL[c].toLowerCase()}</span>
            </a>
          ) : (
            <span key={c} className="zero">
              <span className="count">0</span>
              <span>{CLASS_LABEL[c].toLowerCase()}</span>
            </span>
          );
        })}
      </nav>

      {COMPARE_CLASSES.map((c) => {
        const list = byClass.get(c) ?? [];
        if (list.length === 0) return null;
        const heading = (
          <>
            <span className={`cls cls--${c}`}>{CLASS_LABEL[c]}</span>{" "}
            <span className="muted">{list.length}</span>
          </>
        );
        return (
          <section key={c} id={c} className="section" aria-label={CLASS_LABEL[c]} data-class={c}>
            {c === "still_passing" ? (
              <details>
                <summary>
                  <h2 style={{ display: "inline" }}>{heading}</h2>{" "}
                  <span className="muted small">{CLASS_HELP[c]}</span>
                </summary>
                <ScenarioRows rows={list} base={baseRun.id} cand={candRun.id} />
              </details>
            ) : (
              <>
                <h2>
                  {heading}{" "}
                  <span className="muted small" style={{ fontWeight: 400 }}>
                    {CLASS_HELP[c]}
                  </span>
                </h2>
                <ScenarioRows rows={list} base={baseRun.id} cand={candRun.id} />
              </>
            )}
          </section>
        );
      })}
    </>
  );
}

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
          <p className="muted small">
            Pick a base (usually the last release) and a candidate. Scenarios are classified by each
            run's own per-scenario gate.
          </p>
        </div>
        {picker}
        {runs.length < 2 && <p className="note">Comparing needs at least two stored runs.</p>}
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
