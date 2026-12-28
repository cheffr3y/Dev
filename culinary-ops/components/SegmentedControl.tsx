"use client";

import { cn } from "./ui";

/** A few choices, one of them on: All, Needs work, Ready. */
export function SegmentedControl<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-[9px] bg-control p-[3px]">
      {options.map((option) => {
        const on = option.value === value;
        return <button key={option.value} type="button" aria-pressed={on} onClick={() => onChange(option.value)}
          className={cn("min-h-10 whitespace-nowrap rounded-[7px] px-4 text-[15px] font-medium focus-visible:-outline-offset-2",
            on ? "bg-surface text-brand shadow-[0_1px_2px_color-mix(in_srgb,var(--color-brand)_20%,transparent)]" : "text-muted hover:text-ink")}>
          {option.label}
        </button>;
      })}
    </div>
  );
}
