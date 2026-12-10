import Link from "next/link";

export default function NotFound() {
  return (
    <div className="empty">
      <h1>Not found</h1>
      <p className="muted">
        No run, scenario or trial lives at this address. Runs are addressed by their agent-gate
        run_id; it may not have been uploaded to this instance.
      </p>
      <p>
        <Link href="/">All runs</Link>
      </p>
    </div>
  );
}
