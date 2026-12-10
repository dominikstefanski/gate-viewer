import type { RunSummary } from "@/lib/db/queries/runs";
import { formatDuration, formatTimestamp } from "@/lib/format";

const POLICY_TEXT: Record<string, string> = {
  fail: "disputed trials count as failures",
  code: "disputes follow the code assertions",
  judge: "disputes follow the judge",
};

export function RunFacts({ run }: { run: RunSummary }) {
  return (
    <dl className="facts">
      <div>
        <dt>Run</dt>
        <dd className="mono">{run.id}</dd>
      </div>
      <div>
        <dt>Started</dt>
        <dd>
          {formatTimestamp(run.startedAt)} ({formatDuration(run.startedAt, run.finishedAt)})
        </dd>
      </div>
      <div>
        <dt>Judge</dt>
        <dd>{run.judgeLabel ?? "none"}</dd>
      </div>
      <div>
        <dt>Gate</dt>
        <dd>
          scenario lower bound ≥ {run.minLowerBound}, suite ≥ {run.suiteMinLowerBound} at{" "}
          {Math.round(run.confidence * 100)}%
        </dd>
      </div>
      <div>
        <dt>Trials</dt>
        <dd>
          {run.trialsPerScenario} per scenario;{" "}
          {POLICY_TEXT[run.onDisagreement] ?? run.onDisagreement}
        </dd>
      </div>
    </dl>
  );
}
