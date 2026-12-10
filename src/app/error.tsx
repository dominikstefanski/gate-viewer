"use client";

import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const dbDown = /ECONNREFUSED|DATABASE_URL|connect/i.test(error.message);
  return (
    <div className="empty" role="alert">
      <h1>{dbDown ? "Cannot reach the database" : "Something went wrong"}</h1>
      <p className="muted">
        {dbDown
          ? "Start it with `pnpm db:up` (and `pnpm db:migrate` on first run), then retry."
          : "The page failed to render. The server log has the details."}
      </p>
      {error.digest && <p className="id">digest {error.digest}</p>}
      <p>
        <button type="button" className="button" onClick={reset}>
          Retry
        </button>
      </p>
    </div>
  );
}
