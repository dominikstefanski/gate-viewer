import { formatInterval, formatProportion } from "@/lib/format";

const pct = (x: number) => `${(Math.min(1, Math.max(0, x)) * 100).toFixed(2)}%`;

/**
 * Pass rate with its Wilson interval, as text first and a to-scale strip second. The
 * dashed line is the gate threshold the interval's lower end has to clear.
 */
export function RateWithInterval({
  passes,
  trials,
  low,
  high,
  gate,
}: {
  passes: number;
  trials: number;
  low: number;
  high: number;
  gate?: number;
}) {
  const rate = trials ? passes / trials : 0;
  return (
    <span className="rate">
      <span className="rate__text">
        {passes}/{trials} <span className="rate__ci">{formatInterval(low, high)}</span>
      </span>
      <span
        className="strip"
        role="img"
        aria-label={`pass rate ${formatProportion(rate)}, interval ${formatInterval(low, high)}${
          gate !== undefined ? `, gate at ${formatProportion(gate)}` : ""
        }`}
      >
        <span className="strip__track" />
        <span
          className="strip__ci"
          style={{ left: pct(low), width: `calc(${pct(high - low)} + 1px)` }}
        />
        {gate !== undefined && <span className="strip__gate" style={{ left: pct(gate) }} />}
        <span className="strip__point" style={{ left: pct(rate) }} />
      </span>
    </span>
  );
}
