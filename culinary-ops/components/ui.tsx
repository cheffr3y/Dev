import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

// Roadmap 5.3: one page header for every screen. Title; a context line (venue · date · status);
// one primary action; anything else goes in the "More" menu. Older pages pass only a subtitle.
export type PageMenuItem = { label: string; href: string; external?: boolean };
export function PageHeader({
  title,
  subtitle,
  context,
  action,
  more,
}: {
  title: string;
  subtitle?: string;
  context?: Array<string | null | undefined | false>;
  action?: ReactNode;
  more?: PageMenuItem[];
}) {
  const facts = (context ?? []).filter((fact): fact is string => Boolean(fact));
  return (
    <div className="workday-page-header mb-6 flex flex-wrap items-center justify-between gap-4">
      {/* The text gives way first, so the action stays top right on a desktop. */}
      <div className="min-w-0 max-w-3xl flex-1 basis-80">
        <h1 className="font-display text-title text-ink print:text-[30px] print:leading-tight print:tracking-[-0.015em]">
          {title}
        </h1>
        {facts.length > 0 && <p className="mt-1 flex flex-wrap gap-x-4 text-[15px] text-muted print:block print:text-sm print:font-medium print:text-zinc-600" aria-label="Context">
          {facts.map((fact, index) => <span key={index}>{index > 0 && <span className="hidden print:inline"> · </span>}{fact}</span>)}
        </p>}
        {subtitle && (
          <p className="mt-1 text-[15px] text-muted print:text-sm print:text-zinc-500">
            {subtitle}
          </p>
        )}
      </div>
      {(action || more?.length) && <div className="no-print ml-auto flex flex-wrap items-center gap-2 max-sm:ml-0">
        {action}
        {more && more.length > 0 && <details className="relative">
          <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-lg border border-field-line bg-surface px-4 text-[15px] font-medium text-ink hover:bg-panel" aria-label="More actions">More</summary>
          <ul className="absolute right-0 z-30 mt-1 min-w-48 rounded-xl border border-line-strong bg-surface p-1.5">
            {more.map(item => <li key={item.href}><Link href={item.href} target={item.external ? "_blank" : undefined} className="flex min-h-11 items-center rounded-lg px-3 text-sm text-ink hover:bg-selected">{item.label}</Link></li>)}
          </ul>
        </details>}
      </div>}
    </div>
  );
}

export function Card({
  children,
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      {...props}
      className={cn(
        "rounded-xl border border-hairline bg-canvas print:rounded-lg",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A named, keyboard-focusable scrolling region for operational tables. */
export function TableScroll({
  children,
  className,
  ...props
}: ComponentProps<"div"> & { "aria-label": string }) {
  return (
    <div role="region" tabIndex={0} {...props} className={cn("data-table-scroll overflow-x-auto", className)}>
      {children}
    </div>
  );
}

export function CardHeader({ children }: { children: ReactNode }) {
  return (
    <div className="border-b border-hairline px-4 py-3 text-base font-semibold text-ink print:py-2.5 print:text-xs print:text-zinc-600">
      {children}
    </div>
  );
}

// One size everywhere: 44px tall, 8px corners. Print keeps the smaller button it had (paper.css).
const buttonBase = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-4 text-[15px] font-medium leading-tight transition-colors disabled:opacity-50 print:min-h-0 print:rounded-md print:px-3 print:py-1.5 print:text-sm";
const buttonStyles = {
  primary: "border-transparent bg-primary text-white hover:bg-brand-soft",
  secondary: "border-field-line bg-surface text-ink hover:bg-panel print:border-hairline",
  danger: "border-danger-line bg-danger-bg text-danger hover:border-danger",
  gold: "border-transparent bg-primary text-white hover:bg-brand-soft",
};

export function Button({
  children,
  variant = "primary",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: keyof typeof buttonStyles }) {
  return (
    <button
      className={cn(
        buttonBase,
        buttonStyles[variant],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function LinkButton({
  children,
  href,
  target,
  variant = "primary",
  className,
}: {
  children: ReactNode;
  href: string;
  target?: string;
  variant?: keyof typeof buttonStyles;
  className?: string;
}) {
  return (
    <Link
      href={href}
      target={target}
      className={cn(
        buttonBase,
        buttonStyles[variant],
        className,
      )}
    >
      {children}
    </Link>
  );
}

const fieldBase =
  "min-h-11 w-full rounded-lg border border-field-line bg-surface px-3 py-2 text-base text-ink placeholder:text-muted focus:border-data focus:outline-none focus:ring-1 focus:ring-data md:text-[15px] print:min-h-0 print:rounded-sm print:border-zinc-300 print:bg-canvas print:text-sm file:mr-3 file:cursor-pointer file:rounded file:border-0 file:bg-stone file:px-3 file:py-1 file:text-sm file:font-medium file:text-ink";

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-ink print:mb-1 print:text-xs print:font-semibold print:uppercase print:tracking-[0.02em] print:text-zinc-600">
        {label}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[13px] text-muted print:text-xs print:text-zinc-500">{hint}</span>}
    </label>
  );
}

export function Input(props: ComponentProps<"input">) {
  return <input {...props} className={cn(fieldBase, props.className)} />;
}

/** The browser's own date picker in the shared field style. */
export function DateInput(props: Omit<ComponentProps<"input">, "type">) {
  return <Input {...props} type="date" className={cn("print:min-h-[38px]", props.className)} />;
}

export function Textarea(props: ComponentProps<"textarea">) {
  return <textarea {...props} className={cn(fieldBase, "min-h-[80px]", props.className)} />;
}

export function Select(props: ComponentProps<"select">) {
  return <select {...props} className={cn(fieldBase, props.className)} />;
}

const badgeStyles = {
  gray: "border-hairline bg-zinc-50 text-zinc-600",
  green: "border-good-600/30 bg-good-100 text-good-700",
  red: "border-safety-200 bg-safety-50 text-safety-600",
  amber: "border-watch-300 bg-watch-50 text-watch-700",
  blue: "border-action/25 bg-action-soft text-action",
};

export function Badge({
  children,
  color = "gray",
  className,
  ...props
}: Omit<ComponentProps<"span">, "color"> & {
  color?: keyof typeof badgeStyles;
}) {
  return (
    <span
      {...props}
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums",
        badgeStyles[color],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-panel px-6 py-12 text-center print:rounded-lg print:border print:border-dashed print:border-zinc-300 print:bg-zinc-50">
      <p className="text-[15px] font-medium text-ink print:text-sm print:text-zinc-600">{title}</p>
      {hint && <p className="mt-1 text-sm text-zinc-500">{hint}</p>}
    </div>
  );
}

/** One figure with its label: plain and large, no box around it. */
export function StatCard({
  label,
  value,
  sub,
  href,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  href?: string;
}) {
  const inner = (
    <div className={cn("min-w-0 print:rounded-lg print:border print:border-hairline print:bg-canvas print:p-4", href && "rounded-lg hover:bg-panel")}>
      <p className="text-sm text-muted print:text-xs print:font-semibold print:uppercase print:tracking-[0.02em] print:text-zinc-600">{label}</p>
      <p className="mt-0.5 text-figure text-ink print:mt-2 print:text-2xl print:leading-none print:tracking-tight print:tabular-nums">{value}</p>
      {sub && <p className="mt-1 text-[13px] text-muted print:mt-2 print:text-xs print:tabular-nums print:text-zinc-500">{sub}</p>}
    </div>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

/** A row of figures that belong together, e.g. gross margin, sales and food cost. */
export function KeyFigures({ figures, label = "Key figures" }: {
  label?: string;
  figures: { label: string; value: ReactNode; note?: ReactNode }[];
}) {
  return (
    <dl aria-label={label} className="flex flex-wrap gap-x-11 gap-y-4">
      {figures.map((figure) => <div key={figure.label}>
        <dt className="text-sm text-muted">{figure.label}</dt>
        <dd className="mt-0.5 text-figure text-ink">{figure.value}</dd>
        {figure.note && <dd className="mt-1 text-[13px] text-muted">{figure.note}</dd>}
      </div>)}
    </dl>
  );
}

const noticeStyles = {
  danger: { box: "bg-danger-bg", title: "text-danger" },
  warn: { box: "bg-warn-bg", title: "text-warn" },
};

/** Something wrong (danger) or incomplete (warn). The title says it in words; the color only backs it up. */
export function Notice({ kind, title, children, className }: { kind: keyof typeof noticeStyles; title: string; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-[10px] px-4 py-3 text-[15px] text-ink", noticeStyles[kind].box, className)}>
      <strong className={cn("font-semibold", noticeStyles[kind].title)}>{title}</strong>
      {children && <> {children}</>}
    </div>
  );
}

/**
 * A list on the left and whatever is selected on the right. The panel drops below the list when
 * there isn't room for both, and announces itself when the selection changes.
 */
export function TwoPane({ children, panel, panelLabel }: { children: ReactNode; panel: ReactNode; panelLabel: string }) {
  return (
    <div className="two-pane">
      <div className="two-pane-main">{children}</div>
      <aside aria-label={panelLabel} aria-live="polite" className="two-pane-panel"><div className="two-pane-stay">{panel}</div></aside>
    </div>
  );
}
