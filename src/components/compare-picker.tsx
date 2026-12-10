import type { RunSummary } from "@/lib/db/queries/runs";
import { formatTimestamp } from "@/lib/format";

function label(r: RunSummary) {
  return `${r.agentLabel} · ${r.id} · ${formatTimestamp(r.startedAt)}`;
}

/** A plain GET form: the result is a /compare?base=&cand= URL, no client JS involved. */
export function ComparePicker({
  runs,
  base,
  cand,
}: {
  runs: RunSummary[];
  base?: string;
  cand?: string;
}) {
  return (
    <form action="/compare" method="get" className="inline-form" aria-label="Compare two runs">
      <label className="field">
        Base
        <select name="base" defaultValue={base} required>
          {runs.map((r) => (
            <option key={r.id} value={r.id}>
              {label(r)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Candidate
        <select name="cand" defaultValue={cand} required>
          {runs.map((r) => (
            <option key={r.id} value={r.id}>
              {label(r)}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="button">
        Compare
      </button>
    </form>
  );
}
