/**
 * Swiss / Braun minimalist analog dial: crisp outer ring, subtle tonal face,
 * cardinal + minor ticks, geometric hands, and an accent second hand with counterweight.
 */
function analogAngles(h: number, m: number, s: number) {
  return { hour: ((h % 12) + m / 60) * 30, minute: (m + s / 60) * 6, second: s * 6 };
}

export function AnalogClock({
  h,
  m,
  s,
  seconds,
  accent = true,
  label,
  className,
}: {
  h: number;
  m: number;
  s: number;
  seconds: boolean;
  accent?: boolean;
  label: string;
  className?: string;
}) {
  const a = analogAngles(h, m, s);
  const handAccent = accent ? "var(--today-accent)" : "var(--color-foreground)";
  return (
    <svg role="img" aria-label={label} viewBox="0 0 100 100" className={className}>
      <circle
        cx={50}
        cy={50}
        r={47}
        fill="color-mix(in oklab, var(--color-foreground) 5%, transparent)"
        stroke="var(--color-border)"
        strokeWidth={1.4}
      />
      <circle cx={50} cy={50} r={44.5} fill="none" stroke="var(--color-foreground)" strokeOpacity={0.07} strokeWidth={0.75} />
      {Array.from({ length: 60 }, (_, i) => {
        const hour = i % 5 === 0;
        const cardinal = i % 15 === 0;
        return (
          <line
            key={i}
            x1={50}
            y1={6}
            x2={50}
            y2={cardinal ? 14.5 : hour ? 11.5 : 8.2}
            stroke={cardinal ? "var(--color-foreground)" : "var(--color-muted-foreground)"}
            strokeOpacity={hour ? 0.95 : seconds ? 0.42 : 0.22}
            strokeWidth={cardinal ? 2.2 : hour ? 1.15 : 0.65}
            strokeLinecap="round"
            transform={`rotate(${i * 6} 50 50)`}
          />
        );
      })}
      {/* Hour hand */}
      <line
        x1={50}
        y1={56}
        x2={50}
        y2={25}
        stroke="var(--color-foreground)"
        strokeWidth={3.6}
        strokeLinecap="round"
        transform={`rotate(${a.hour} 50 50)`}
      />
      {/* Minute hand */}
      <line
        x1={50}
        y1={58}
        x2={50}
        y2={14}
        stroke="var(--color-foreground)"
        strokeWidth={2.2}
        strokeLinecap="round"
        transform={`rotate(${a.minute} 50 50)`}
      />
      {seconds ? (
        <g transform={`rotate(${a.second} 50 50)`}>
          <line x1={50} y1={63} x2={50} y2={12} stroke={handAccent} strokeWidth={1.1} strokeLinecap="round" />
          <circle cx={50} cy={17} r={2.1} fill={handAccent} />
        </g>
      ) : null}
      <circle cx={50} cy={50} r={3} fill="var(--color-foreground)" />
      {seconds ? <circle cx={50} cy={50} r={1.2} fill={handAccent} /> : null}
    </svg>
  );
}
