/** Placeholder rows shaped like the table that is loading, so the layout does not jump. */
export function TableSkeleton({ rows = 8, title = true }: { rows?: number; title?: boolean }) {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="visually-hidden">Loading</span>
      {title && (
        <div
          className="skeleton"
          style={{ width: "18rem", height: "1.6rem", marginBottom: "1.5rem" }}
        />
      )}
      {Array.from({ length: rows }, (_, i) => `row-${i}`).map((key, i) => (
        <div
          key={key}
          className="skeleton"
          style={{ height: "2.4rem", marginBottom: "0.5rem", opacity: 1 - i * 0.08 }}
        />
      ))}
    </div>
  );
}
