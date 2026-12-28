"use client";

import { useId, type CSSProperties, type ReactNode } from "react";

/** Try a number and watch what it does. It reports the value and never saves anything itself. */
export function WhatIfSlider({ label, value, min, max, step = 1, format, onChange, children }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
  /** What the value would do, and any Reset or Save button. */
  children?: ReactNode;
}) {
  const id = useId();
  const filled = max > min ? ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100 : 0;
  return (
    <div className="rounded-xl border border-line-strong bg-surface px-[22px] py-5">
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={id} className="text-base font-semibold">{label}</label>
        <output htmlFor={id} className="text-title">{format(value)}</output>
      </div>
      <input id={id} type="range" className="what-if-slider" min={min} max={max} step={step} value={value} aria-valuetext={format(value)}
        style={{ "--filled": `${filled}%` } as CSSProperties} onChange={(event) => onChange(Number(event.target.value))} />
      {children}
    </div>
  );
}
