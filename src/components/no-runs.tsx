import Link from "next/link";

export function NoRuns() {
  return (
    <div className="empty">
      <h2>No runs stored yet</h2>
      <p className="muted">
        Upload an agent-gate <code>results.json</code> on the{" "}
        <Link href="/upload">upload page</Link>, post one from CI, or load the three demo runs.
      </p>
      <pre>{`curl --data-binary @out/results.json http://localhost:3000/api/runs

pnpm db:seed   # loads fixtures/runs/*.json`}</pre>
    </div>
  );
}
