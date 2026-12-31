/** One line over time. `text` says a value; `label` is what the values are. */
export function LineChart({
  points,
  label,
  text,
}: {
  points: { date: string; value: number }[];
  label: string;
  text: (value: number) => string;
}) {
  const values = points.map((point) => point.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const positions = values.map((value, i) => [
    values.length === 1 ? 150 : 6 + (288 * i) / (values.length - 1),
    high === low ? 55 : 100 - (90 * (value - low)) / (high - low),
  ]);
  // Many days would be a solid band of dots.
  const dots = values.length <= 40 ? positions : positions.slice(-1);
  return (
    <>
      <svg
        viewBox="0 0 300 110"
        role="img"
        aria-label={`${label}. ${points.map((point) => `${point.date}, ${text(point.value)}`).join('. ')}`}
      >
        {[10, 55, 100].map((y) => (
          <path key={y} d={`M0 ${y}h300`} stroke="var(--line)" />
        ))}
        {values.length > 1 && (
          <polyline fill="none" stroke="currentColor" strokeWidth="2" points={positions.join(' ')} />
        )}
        {dots.map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={cy} r="4" fill="var(--seal)" stroke="var(--ink)" />
        ))}
      </svg>
      <div className="progress-line muted">
        <span>{shortDay(points[0]!.date)}</span>
        {points.length > 1 && <span>{shortDay(points.at(-1)!.date)}</span>}
      </div>
    </>
  );
}

export const shortDay = (day: string) =>
  new Date(`${day}T12:00`).toLocaleDateString('es', { day: 'numeric', month: 'short' });
