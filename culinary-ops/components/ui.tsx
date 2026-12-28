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
  const line = (context ?? []).filter(Boolean).join(" · ");
  return (
    <div className="workday-page-header mb-6 flex flex-wrap items-center justify-between gap-4">
      {/* The text gives way first, so the action stays top right on a desktop. */}
      <div className="min-w-0 max-w-3xl flex-1 basis-80">
        <h1 className="font-display text-[30px] font-semibold leading-tight tracking-[-0.015em] text-ink">
          {title}
        </h1>
        {line && <p className="mt-1 text-sm font-medium text-zinc-600" aria-label="Context">{line}</p>}
        {subtitle && (
          <p className="mt-1 text-sm text-zinc-500">
            {subtitle}
          </p>
        )}
      </div>
      {(action || more?.length) && <div className="no-print ml-auto flex flex-wrap items-center gap-2 max-sm:ml-0">
        {action}
        {more && more.length > 0 && <details className="relative">
          <summary className="flex min-h-10 cursor-pointer list-none items-center rounded-md border border-hairline bg-canvas px-3 text-sm text-ink hover:border-zinc-400" aria-label="More actions">More ▾</summary>
          <ul className="absolute right-0 z-30 mt-1 min-w-48 rounded-md border border-hairline bg-canvas p-1 shadow-lg">
            {more.map(item => <li key={item.href}><Link href={item.href} target={item.external ? "_blank" : undefined} className="block rounded px-3 py-2 text-sm text-ink hover:bg-stone">{item.label}</Link></li>)}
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
        "rounded-lg border border-hairline bg-canvas",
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
    <div className="border-b border-hairline px-4 py-2.5 text-xs font-semibold text-zinc-600">
      {children}
    </div>
  );
}

const buttonStyles = {
  primary: "rounded-md border border-transparent bg-primary text-white hover:bg-primary/90",
  secondary: "rounded-md border border-hairline bg-canvas text-ink hover:border-zinc-400",
  danger: "rounded-md border border-safety-200 bg-safety-50 text-safety-600 hover:border-safety-600",
  gold: "rounded-md border border-transparent bg-primary text-white hover:bg-primary/90",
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
        "inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50",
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
        "inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
        buttonStyles[variant],
        className,
      )}
    >
      {children}
    </Link>
  );
}

const fieldBase =
  "w-full rounded-sm border border-zinc-300 bg-canvas px-3 py-2 text-sm text-ink placeholder:text-zinc-500 focus:border-form-focus focus:outline-none focus:ring-1 focus:ring-form-focus file:mr-3 file:cursor-pointer file:rounded file:border-0 file:bg-stone file:px-3 file:py-1 file:text-sm file:font-medium file:text-ink";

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
      <span className="mb-1 block text-xs uppercase tracking-[0.02em] text-zinc-600 font-semibold">
        {label}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}
    </label>
  );
}

export function Input(props: ComponentProps<"input">) {
  return <input {...props} className={cn(fieldBase, props.className)} />;
}

/** The browser's own date picker in the shared field style. */
export function DateInput(props: Omit<ComponentProps<"input">, "type">) {
  return <Input {...props} type="date" className={cn("min-h-[38px]", props.className)} />;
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
    <div className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-6 py-12 text-center">
      <p className="text-sm font-medium text-zinc-600">{title}</p>
      {hint && <p className="mt-1 text-sm text-zinc-500">{hint}</p>}
    </div>
  );
}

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
    <Card className="p-4 transition-colors hover:border-zinc-300">
      <p className="text-xs uppercase tracking-[0.02em] text-zinc-600 font-semibold">{label}</p>
      <p className="mt-2 text-2xl font-semibold leading-none tracking-tight tabular-nums text-ink">{value}</p>
      {sub && <p className="mt-2 text-xs tabular-nums text-zinc-500">{sub}</p>}
    </Card>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}
