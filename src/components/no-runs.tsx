import Link from "next/link";

export function NoRuns() {
  return (
    <div className="empty">
      <h2>No runs yet</h2>
      <p className="muted">
        <Link href="/upload">Upload</Link> a <code>results.json</code>, post one from CI, or load
        the demo runs.
      </p>
      <pre>{`curl --data-binary @out/results.json http://localhost:3000/api/runs

pnpm db:seed   # loads fixtures/runs/*.json`}</pre>
    </div>
  );
}
