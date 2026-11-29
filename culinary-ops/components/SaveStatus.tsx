import { Button, cn } from "./ui";

// Roadmap 5.5: one way to say where a save stands, everywhere: Saving… / Saved / a plain error with Retry.
export type SaveState = "idle" | "unsaved" | "saving" | "saved" | "error" | "conflict";

const TEXT: Record<SaveState, string> = {
  idle: "No unsaved changes",
  unsaved: "Unsaved changes",
  saving: "Saving…",
  saved: "Saved",
  error: "Couldn't save. Your changes are still here.",
  conflict: "This changed somewhere else. Reload to see the saved copy.",
};

export function SaveStatus({ state, message, onRetry, retryLabel = "Retry", className }: {
  state: SaveState; message?: string; onRetry?: () => void; retryLabel?: string; className?: string;
}) {
  const failed = state === "error" || state === "conflict";
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-2 text-sm", failed ? "text-watch-800" : "text-zinc-500", className)}>
      <span role={failed ? "alert" : "status"}>{message ?? TEXT[state]}</span>
      {failed && onRetry && <Button type="button" variant="secondary" onClick={onRetry}>{retryLabel}</Button>}
    </span>
  );
}
