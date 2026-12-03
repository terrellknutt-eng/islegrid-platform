export function Wordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <svg
        width="13"
        height="13"
        viewBox="0 0 13 13"
        aria-hidden="true"
        className="shrink-0"
      >
        {[1.5, 6.5, 11.5].flatMap((y) =>
          [1.5, 6.5, 11.5].map((x) => (
            <circle
              key={`${x}-${y}`}
              cx={x}
              cy={y}
              r={x === 6.5 && y === 6.5 ? 1.5 : 1.1}
              fill="currentColor"
            />
          )),
        )}
      </svg>
      <span className="text-[13px] font-medium tracking-[0.2em]">
        ISLE GRID
      </span>
    </span>
  );
}
