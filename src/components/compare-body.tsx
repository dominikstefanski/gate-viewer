import Link from "next/link";
import { CLASS_LABEL, COMPARE_CLASSES, type CompareClass } from "@/lib/compare/classify";
import { firstDiffLabel } from "@/lib/compare/first-diff-label";
import { getDb } from "@/lib/db/client";
import { type ComparedScenario, compareRuns } from "@/lib/db/queries/compare";
import type { RunSummary } from "@/lib/db/queries/runs";
import { compareScenarioHref, scenarioHref } from "@/lib/format";

const CLASS_HELP: Record<CompareClass, string> = {
  regressed: "passed in base, fails in candidate",
  fixed: "failed in base, passes in candidate",
  still_failing: "fails in both",
  added: "candidate only",
  removed: "base only",
  still_passing: "passes in both",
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
            <th scope="col">First difference</th>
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
                      {firstDiffLabel(r)}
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
export async function CompareBody({
  baseRun,
  candRun,
}: {
  baseRun: RunSummary;
  candRun: RunSummary;
}) {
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
                  <h2 className="inline-heading">{heading}</h2>{" "}
                  <span className="muted small">{CLASS_HELP[c]}</span>
                </summary>
                <ScenarioRows rows={list} base={baseRun.id} cand={candRun.id} />
              </details>
            ) : (
              <>
                <h2>
                  {heading} <span className="muted small heading-note">{CLASS_HELP[c]}</span>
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
