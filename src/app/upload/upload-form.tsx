"use client";

import Link from "next/link";
import { type DragEvent, useId, useState } from "react";

type Issue = { path: string; message: string };

type State =
  | { phase: "idle" }
  | { phase: "uploading"; name: string }
  | {
      phase: "stored";
      name: string;
      status: "created" | "unchanged";
      url: string;
      runId: string;
      warnings: Issue[];
    }
  | {
      phase: "rejected";
      name: string;
      title: string;
      detail?: string;
      issues?: Issue[];
      url?: string;
    };

/**
 * Posts the file to the same endpoint CI uses, so the browser path and the curl path go
 * through identical validation and produce identical errors.
 */
export function UploadForm() {
  const [state, setState] = useState<State>({ phase: "idle" });
  const [over, setOver] = useState(false);
  const inputId = useId();

  async function upload(file: File) {
    setState({ phase: "uploading", name: file.name });
    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: await file.text(),
      });
      const body = await res.json();
      if (res.status === 201 || res.status === 200) {
        setState({
          phase: "stored",
          name: file.name,
          status: body.status,
          url: body.url,
          runId: body.run_id,
          warnings: body.warnings ?? [],
        });
      } else if (res.status === 422) {
        setState({
          phase: "rejected",
          name: file.name,
          title: "The file does not match the agent-gate results schema.",
          issues: body.issues,
        });
      } else if (res.status === 400) {
        setState({
          phase: "rejected",
          name: file.name,
          title: "The file is not valid JSON.",
          detail: body.message,
        });
      } else if (res.status === 409) {
        setState({
          phase: "rejected",
          name: file.name,
          title: "A different run with this run_id is already stored.",
          detail: body.message,
          url: body.url,
        });
      } else if (res.status === 413) {
        setState({
          phase: "rejected",
          name: file.name,
          title: "The file is larger than the 50 MB upload limit.",
        });
      } else {
        setState({
          phase: "rejected",
          name: file.name,
          title: `Upload failed (HTTP ${res.status}).`,
        });
      }
    } catch (err) {
      setState({
        phase: "rejected",
        name: file.name,
        title: "Could not reach the server.",
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  function onDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files[0];
    if (file) void upload(file);
  }

  return (
    <>
      <label
        htmlFor={inputId}
        className={`dropzone${over ? " is-over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <span>
          Choose a <code>results.json</code> or drop it here.
        </span>
        <input
          id={inputId}
          type="file"
          accept="application/json,.json"
          disabled={state.phase === "uploading"}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (file) void upload(file);
            e.currentTarget.value = "";
          }}
        />
      </label>

      <div aria-live="polite" className="section">
        {state.phase === "uploading" && <p className="muted">Uploading {state.name}…</p>}
        {state.phase === "stored" && (
          <div className="note">
            <p>
              {state.status === "created" ? "Stored" : "Already stored, unchanged:"} run{" "}
              <Link href={state.url}>{state.runId}</Link> from {state.name}.
            </p>
            {state.warnings.length > 0 && (
              <>
                <p className="muted">Fields this viewer does not know were ignored:</p>
                <ul className="reasons">
                  {state.warnings.map((w) => (
                    <li key={`${w.path}:${w.message}`}>
                      <code>{w.path}</code> {w.message}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
        {state.phase === "rejected" && (
          <div className="note note--fail issues" role="alert">
            <p>
              <strong>{state.name}</strong>: {state.title}
            </p>
            {state.detail && <p className="muted">{state.detail}</p>}
            {state.url && (
              <p>
                <Link href={state.url}>Open the stored run</Link>
              </p>
            )}
            {state.issues && (
              <table className="diff">
                <thead>
                  <tr>
                    <th scope="col">path</th>
                    <th scope="col">problem</th>
                  </tr>
                </thead>
                <tbody>
                  {state.issues.map((i) => (
                    <tr key={`${i.path}:${i.message}`} className="is-mismatch">
                      <td>{i.path}</td>
                      <td>{i.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </>
  );
}
