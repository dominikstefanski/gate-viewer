import type { Metadata } from "next";
import { UploadForm } from "./upload-form";

export const metadata: Metadata = { title: "Upload" };

export default function UploadPage() {
  return (
    <>
      <div className="page-head">
        <h1>Upload a run</h1>
        <p className="muted small">
          Accepts agent-gate results schema 1.x. Re-uploading the same file is a no-op; a different
          file with an existing run_id is refused.
        </p>
      </div>
      <UploadForm />
      <section className="section" aria-labelledby="ci-h">
        <h2 id="ci-h">From CI</h2>
        <p className="small muted" style={{ marginBottom: "var(--space-2)" }}>
          The page posts to the same endpoint. 201 means stored, 200 already stored, 409 run_id
          conflict, 422 schema errors (listed in the body), 400 not JSON.
        </p>
        <pre className="note">{`agent-gate run scenarios/ --agent my_agent:v2 --out out/
curl --fail-with-body --data-binary @out/results.json \\
  http://localhost:3000/api/runs`}</pre>
      </section>
    </>
  );
}
