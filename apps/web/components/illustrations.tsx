// Deterministic, illustrative graphics for the intelligence section.
// They depict no real data and are labelled as illustrations in the UI.

const W = 320;
const H = 200;
const r2 = (n: number) => Math.round(n * 100) / 100;

function gaussian(x: number, y: number, cx: number, cy: number, s: number) {
  return Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * s * s));
}

export function DensityIllustration() {
  const clusters: [number, number, number, number][] = [
    [92, 78, 30, 1],
    [210, 120, 24, 0.85],
    [250, 56, 16, 0.6],
    [140, 150, 18, 0.5],
  ];
  const dots = [];
  for (let gy = 0; gy < 20; gy++) {
    for (let gx = 0; gx < 32; gx++) {
      const x = 5 + gx * 10;
      const y = 5 + gy * 10;
      const f = Math.min(
        1,
        clusters.reduce(
          (s, [cx, cy, sd, w]) => s + w * gaussian(x, y, cx, cy, sd),
          0,
        ),
      );
      dots.push(
        <circle
          key={`${gx}-${gy}`}
          cx={x}
          cy={y}
          r={r2(0.7 + f * 3.1)}
          opacity={r2(0.18 + f * 0.82)}
        />,
      );
    }
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" aria-hidden="true">
      <g fill="currentColor">{dots}</g>
      <g fill="none" stroke="currentColor" strokeWidth="0.75">
        <circle cx="92" cy="78" r="44" opacity="0.35" />
        <line x1="136" y1="78" x2="168" y2="38" opacity="0.5" />
        <line x1="168" y1="38" x2="196" y2="38" opacity="0.5" />
      </g>
    </svg>
  );
}

export function FlowIllustration() {
  const nodes: [number, number][] = [
    [40, 150],
    [96, 60],
    [168, 120],
    [232, 44],
    [286, 132],
    [120, 176],
  ];
  const edges: [number, number, number][] = [
    [0, 1, 0.3],
    [1, 2, -0.25],
    [2, 3, 0.3],
    [3, 4, 0.25],
    [2, 4, -0.2],
    [0, 5, -0.3],
    [5, 2, 0.25],
    [1, 3, 0.18],
  ];
  const grid = [];
  for (let gy = 0; gy < 20; gy++) {
    for (let gx = 0; gx < 32; gx++) {
      grid.push(
        <circle
          key={`${gx}-${gy}`}
          cx={5 + gx * 10}
          cy={5 + gy * 10}
          r="0.7"
        />,
      );
    }
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" aria-hidden="true">
      <g fill="currentColor" opacity="0.22">
        {grid}
      </g>
      <g fill="none" stroke="currentColor" strokeWidth="1">
        {edges.map(([a, b, bend], i) => {
          const [x1, y1] = nodes[a] ?? [0, 0];
          const [x2, y2] = nodes[b] ?? [0, 0];
          const mx = (x1 + x2) / 2 - (y2 - y1) * bend;
          const my = (y1 + y2) / 2 + (x2 - x1) * bend;
          return (
            <path
              key={i}
              d={`M${x1} ${y1}Q${r2(mx)} ${r2(my)} ${x2} ${y2}`}
              opacity={i % 3 === 2 ? 0.35 : 0.8}
              strokeDasharray={i % 3 === 2 ? '2 3' : undefined}
            />
          );
        })}
      </g>
      {nodes.map(([x, y], i) => (
        <g key={i}>
          <circle
            cx={x}
            cy={y}
            r="6.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="0.75"
            opacity="0.4"
          />
          <circle cx={x} cy={y} r="2.6" fill="currentColor" />
        </g>
      ))}
    </svg>
  );
}

export function ContourIllustration() {
  const cx = 168;
  const cy = 104;
  const paths = [];
  for (let k = 1; k <= 9; k++) {
    const base = k * 15;
    let d = '';
    for (let s = 0; s <= 96; s++) {
      const t = (s / 96) * Math.PI * 2;
      const rr =
        base *
        (1 +
          0.14 * Math.sin(3 * t + k * 0.45) +
          0.07 * Math.cos(5 * t - k * 0.3) +
          0.04 * Math.sin(7 * t + k));
      const x = cx + rr * Math.cos(t) * 1.35;
      const y = cy + rr * Math.sin(t) * 0.82;
      d += `${s === 0 ? 'M' : 'L'}${r2(x)} ${r2(y)}`;
    }
    paths.push(<path key={k} d={`${d}Z`} opacity={r2(1 - k * 0.075)} />);
  }
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full overflow-hidden"
      aria-hidden="true"
    >
      <defs>
        <clipPath id="contour-clip">
          <rect width={W} height={H} />
        </clipPath>
      </defs>
      <g
        clipPath="url(#contour-clip)"
        fill="none"
        stroke="currentColor"
        strokeWidth="0.9"
      >
        {paths}
      </g>
      <g fill="currentColor">
        <circle cx={cx + 6} cy={cy - 3} r="2.4" />
      </g>
    </svg>
  );
}
