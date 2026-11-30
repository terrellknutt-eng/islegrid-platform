interface SectionHeadingProps {
  index: string;
  label: string;
  title: string;
  body?: string;
  tone?: 'dark' | 'light';
}

export function SectionHeading({
  index,
  label,
  title,
  body,
  tone = 'dark',
}: SectionHeadingProps) {
  return (
    <div className="grid gap-6 lg:grid-cols-12 lg:gap-8">
      <p className="eyebrow text-neutral-500 lg:col-span-3 lg:pt-3">
        <span className="tabular-nums">{index}</span>
        <span className="mx-3 opacity-50">—</span>
        {label}
      </p>
      <div className="lg:col-span-9">
        <h2 className="max-w-[18ch] text-[clamp(2.125rem,5vw,4.25rem)] font-medium leading-[1.02] tracking-[-0.04em]">
          {title}
        </h2>
        {body && (
          <p
            className={`mt-6 max-w-xl text-[1.0625rem] leading-relaxed ${
              tone === 'dark' ? 'text-neutral-400' : 'text-neutral-600'
            }`}
          >
            {body}
          </p>
        )}
      </div>
    </div>
  );
}
