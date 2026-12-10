import Link from "next/link";

export default function NotFound() {
  return (
    <div className="empty">
      <h1>Not found</h1>
      <p className="muted">
        No run, scenario or trial at this address. The run may not have been uploaded here.
      </p>
      <p>
        <Link href="/">All runs</Link>
      </p>
    </div>
  );
}
