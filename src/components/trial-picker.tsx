import Link from "next/link";
import type { TrialDetail } from "@/lib/db/queries/runs";
import { trialHref } from "@/lib/format";
import { TrialStatus } from "./status";

/** One side's trial: its status, a mark per sibling trial to switch, and the judge's reason. */
export function TrialPicker({
  label,
  detail,
  runId,
  hrefFor,
}: {
  label: string;
  detail: TrialDetail;
  runId: string;
  hrefFor: (trial: number) => string;
}) {
  return (
    <div className="vs__side">
      <h2 className="side-heading">{label}</h2>
      <span>
        <Link href={trialHref(runId, detail.scenario.scenarioId, detail.trial.trialIndex)}>
          Trial {detail.trial.trialIndex}
        </Link>{" "}
        <TrialStatus status={detail.trial.status} disagreement={detail.trial.disagreement} />
      </span>
      <span className="marks">
        {detail.siblings.map((s) => (
          <Link
            key={s.trialIndex}
            href={hrefFor(s.trialIndex)}
            className={`mark mark--${s.status}`}
            aria-label={`${label} trial ${s.trialIndex}: ${s.status}`}
            title={`Trial ${s.trialIndex}: ${s.status}`}
            aria-current={s.trialIndex === detail.trial.trialIndex ? "page" : undefined}
            scroll={false}
          />
        ))}
      </span>
      {detail.verdict && (
        <span className="small muted">
          Judge{" "}
          {detail.verdict.passed === null
            ? "gave no verdict"
            : detail.verdict.passed
              ? "passed"
              : "failed"}
          : {detail.verdict.reason}
        </span>
      )}
    </div>
  );
}
