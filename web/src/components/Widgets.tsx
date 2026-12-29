/** Speed gauge: a half-circle arc with the yard limit marked. */
export function Gauge({ speed, limit, max = 40 }: { speed: number; limit: number; max?: number }) {
  const v = Math.abs(speed);
  const pct = Math.min(100, (v / max) * 100);
  const over = v > limit;
  const a = Math.PI * (1 - limit / max);
  const lx = 60 + 50 * Math.cos(a), ly = 60 - 50 * Math.sin(a);
  return (
    <div className="gauge" role="img" aria-label={`Speed ${Math.round(v)} kilometres per hour, limit ${limit}`}>
      <svg viewBox="0 0 120 70">
        <path d="M10 60A50 50 0 0 1 110 60" fill="none" stroke="var(--rule)" strokeWidth="9" strokeLinecap="round" pathLength={100} />
        <path d="M10 60A50 50 0 0 1 110 60" fill="none" stroke={over ? 'var(--coral)' : 'var(--teal)'} strokeWidth="9" strokeLinecap="round" pathLength={100} strokeDasharray={`${pct} 100`} />
        <circle cx={lx} cy={ly} r="3" fill="var(--ink)" />
      </svg>
      <b>{Math.round(v)}</b>
      <span className="note">km/h · limit {limit}</span>
    </div>
  );
}

/** Circular score indicator. */
export function Ring({ value, max = 100, pass, size = 120, label = 'of 100' }: { value: number; max?: number; pass: boolean; size?: number; label?: string }) {
  const r = 45, c = 2 * Math.PI * r;
  return (
    <svg className="ring" width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={`Score ${value} ${label}`}>
      <circle className="bg" cx="60" cy="60" r={r} />
      <circle className="fg" cx="60" cy="60" r={r} stroke={pass ? 'var(--teal)' : 'var(--coral)'} strokeDasharray={`${(value / max) * c} ${c}`} />
      <text x="60" y="66" fontSize="30">{value}</text>
      <text className="sm" x="60" y="84">{label}</text>
    </svg>
  );
}

const ZONES: Record<string, { x: number; y: number; name: string }> = {
  L: { x: 60, y: 150, name: 'Left mirror' },
  C: { x: 200, y: 60, name: 'Ahead' },
  R: { x: 340, y: 150, name: 'Right mirror' },
  SL: { x: 90, y: 100, name: 'Left shoulder' },
  SR: { x: 310, y: 100, name: 'Right shoulder' },
};

/** Cabin camera view: where the driver is looking. */
export function Cabin({ gaze }: { gaze: string }) {
  const g = ZONES[gaze] ?? ZONES['C']!;
  return (
    <svg className="cabs" viewBox="0 0 400 240" role="img" aria-label={`Driver is looking: ${g.name}`}>
      <rect width="400" height="240" fill="var(--surf2)" />
      <path className="cab-body" d="M30 230V120Q30 40 120 30H280Q370 40 370 120V230Z" />
      <path className="wsc" d="M70 110Q90 52 140 46H260Q310 52 330 110Z" />
      {Object.entries(ZONES).map(([k, z]) => <circle key={k} className={`zone ${k === gaze ? 'on' : ''}`} cx={z.x} cy={z.y} r={k === 'C' ? 14 : 11} />)}
      <circle className="head" cx="200" cy="170" r="22" />
      <line className="gaze" x1="200" y1="170" x2={g.x} y2={g.y} />
      <text x="200" y="228" textAnchor="middle">Looking: {g.name}</text>
    </svg>
  );
}
