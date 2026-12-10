import { previewJson } from "@/lib/format";

/** Collapsible JSON. Native <details>, so it is keyboard operable without client JS. */
export function JsonView({
  value,
  label,
  open = false,
}: {
  value: unknown;
  label?: string;
  open?: boolean;
}) {
  return (
    <details className="json" open={open}>
      <summary>
        {label && <span>{label}</span>}
        <span className="json-preview">{previewJson(value)}</span>
      </summary>
      <pre>{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}
