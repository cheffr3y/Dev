"use client";
import type { ComponentProps } from "react";
import { Button } from "./ui";

/**
 * A submit button that asks before a destructive or access-changing action.
 * Pass `variant` to look like a standard Button; otherwise it is a plain styled button.
 */
export function ConfirmSubmitButton({ message, variant, onClick, children, ...props }: Omit<ComponentProps<"button">, "type"> & {
  message: string; variant?: ComponentProps<typeof Button>["variant"];
}) {
  const ask = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!window.confirm(message)) { event.preventDefault(); return; }
    onClick?.(event);
  };
  return variant
    ? <Button type="submit" variant={variant} onClick={ask} {...props}>{children}</Button>
    : <button type="submit" onClick={ask} {...props}>{children}</button>;
}
