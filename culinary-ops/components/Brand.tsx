import { cn } from "./ui";

/*
 * angryshallot identity. The shallot mark is line art drawn in currentColor so
 * it inherits text color on the top bar, white pages, and paper.
 */
export function ShallotMark({ className, strokeWidth = 2.6 }: { className?: string; strokeWidth?: number }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <g transform="rotate(-9 32 34)">
        <path d="M33 9C31 17 25 22 18 29C10 37 9.5 49 17 55.5C24 61 40 61 47 55.5C54.5 49 54 37 46 29C39 22 35 17 33 9Z" />
        <path d="M32.5 13C29 23 22 30 20.5 41C19.5 49 23 55 28 58" />
        <path d="M33.5 13C37 23 44 30 45.5 41C46.5 49 43 55 38 58" />
        <path d="M33 16C31 28 28 40 30 58.5" />
        <path d="M33 9C34 5 37.5 2.5 43 2.5" />
        <path d="M33 9C32 6 29.5 4 26.5 3.5" />
        <path d="M28 59.5L26 62.5M33 60V63M38 59.5L40 62.5" />
      </g>
    </svg>
  );
}

/** The one place Fraunces appears on screen. In print it ends in the paprika period of the paper look. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("font-wordmark font-semibold tracking-[-0.01em] print:tracking-[-0.02em]", className)}>
      angryshallot<span className="brand-period text-paprika">.</span>
    </span>
  );
}

/** Mark and name together, for the top bar and the phone menu. */
export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-white", className)}>
      <ShallotMark className="h-7 w-7 shrink-0" />
      <Wordmark className="text-xl leading-none" />
    </span>
  );
}

// The house accent on printouts (print redesign v3.1): hairline · shallot · hairline.
// Paprika on screen and in color; print.css turns it mid-gray for black-and-white.
export function ShallotDivider({ label, className }: { label?: string; className?: string }) {
  return (
    <div className={cn("shallot-divider flex items-center gap-3 text-paprika", className)} aria-hidden="true">
      <span className="h-px flex-1 bg-current opacity-60" />
      <ShallotMark className="h-4 w-4 shrink-0" strokeWidth={3.4} />
      {label && <span className="font-display text-xs italic">{label}</span>}
      <span className="h-px flex-1 bg-current opacity-60" />
    </div>
  );
}

// The paprika period that ends titles and section names.
export function Period() {
  return <span aria-hidden="true" className="brand-period text-paprika">.</span>;
}
