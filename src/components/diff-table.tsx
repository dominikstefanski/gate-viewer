import type { DiffRow } from "@/lib/transcript/value-diff";

function show(value: unknown): string {
  if (value === undefined) return "(absent)";
  return JSON.stringify(value);
}

const STATUS_WORD: Record<DiffRow["status"], string> = {
  match: "same",
  mismatch: "differs",
  missing: "missing",
  unexpected: "extra",
};

/** Expected vs actual, one row per expected path; differing rows are marked in words too. */
export function DiffTable({ rows }: { rows: DiffRow[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="diff-wrap">
      <table className="diff">
        <thead>
          <tr>
            <th scope="col">path</th>
            <th scope="col">expected</th>
            <th scope="col">actual</th>
            <th scope="col">
              <span className="visually-hidden">result</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.path} className={`is-${r.status}`}>
              <td>{r.path}</td>
              <td>{r.matcher ? `<${r.matcher}>` : show(r.expected)}</td>
              <td>{show(r.actual)}</td>
              <td className="diff__status">{STATUS_WORD[r.status]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
