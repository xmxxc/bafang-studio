interface Point {
  label: string;
  value: number;
}
export default function TrendChart({ points, label }: { points: Point[]; label: string }) {
  const valid = points.filter((point) => Number.isFinite(point.value));
  if (valid.length < 2) return null;
  const values = valid.map((point) => point.value);
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const line = valid
    .map(
      (point, index) =>
        `${(index / (valid.length - 1)) * 100},${90 - ((point.value - min) / span) * 80}`,
    )
    .join(' ');
  return (
    <figure className="mt-4">
      <svg
        role="img"
        aria-label={label}
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="h-36 w-full"
      >
        <polyline
          points={line}
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
          className="text-red-400"
        />
      </svg>
      <figcaption className="flex justify-between text-xs text-[var(--app-shell-muted)]">
        <span>{valid[0].label}</span>
        <span>{valid[valid.length - 1].label}</span>
      </figcaption>
    </figure>
  );
}
