import type { Week } from "./compute";

const W = 320;
const H = 150;
const PAD = { l: 34, r: 8, t: 10, b: 24 };

/** « 2027-W09 » → « S09 » */
const weekLabel = (key: string) => `S${key.slice(-2)}`;

/** Weekly attendance rate, plain SVG (no chart lib). The dashed line is the alert threshold. */
export function RateChart({ weeks, threshold }: { weeks: Week[]; threshold: number }) {
  if (weeks.length < 2) return null; // one point is not a trend: the summary line says it
  const x = (i: number) => PAD.l + (i * (W - PAD.l - PAD.r)) / (weeks.length - 1);
  const y = (rate: number) => PAD.t + (1 - rate) * (H - PAD.t - PAD.b);
  const pts = weeks.flatMap((w, i) => (w.rate === null ? [] : [{ i, rate: w.rate, key: w.key }]));
  const last = weeks.length - 1;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mx-auto w-full max-w-xl text-brand"
      role="img"
      aria-label={`Taux de présence par semaine, de ${weekLabel(weeks[0]!.key)} à ${weekLabel(weeks[last]!.key)} : ${pts.map((p) => `${weekLabel(p.key)} ${Math.round(p.rate * 100)} %`).join(", ")}.`}
    >
      {[0, 0.5, 1].map((g) => (
        <g key={g} className="text-line">
          <line
            x1={PAD.l}
            x2={W - PAD.r}
            y1={y(g)}
            y2={y(g)}
            stroke="currentColor"
            strokeWidth="0.5"
          />
          <text x={PAD.l - 4} y={y(g) + 4} textAnchor="end" fontSize="10" fill="var(--muted)">
            {g * 100} %
          </text>
        </g>
      ))}
      <line
        x1={PAD.l}
        x2={W - PAD.r}
        y1={y(threshold / 100)}
        y2={y(threshold / 100)}
        stroke="var(--danger)"
        strokeWidth="1"
        strokeDasharray="4 3"
      />
      <polyline
        points={pts.map((p) => `${x(p.i)},${y(p.rate)}`).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {weeks.length <= 24 &&
        pts.map((p) => <circle key={p.key} cx={x(p.i)} cy={y(p.rate)} r="3" fill="currentColor" />)}
      {[0, last].map((i) => (
        <text
          key={i}
          x={x(i)}
          y={H - 6}
          textAnchor={i === 0 ? "start" : "end"}
          fontSize="10"
          fill="var(--muted)"
        >
          {weekLabel(weeks[i]!.key)}
        </text>
      ))}
    </svg>
  );
}
