"use client";

import { useEffect, useEffectEvent } from "react";
import { guardLeaving } from "@/lib/workspace/leave-guard";

const WAIT_MS = 8000;
type Place = { pathname: string; search: string; origin?: string };

/**
 * Asks before the chef leaves unsaved work: links, other forms, ⌘K, closing the tab and, with `back`,
 * the browser's Back button. Running saves get a moment to finish first.
 */
export function useLeaveGuard({ unsaved, settle, message, stays, holdsForm, back = false }: {
  unsaved: () => boolean;
  settle: () => Promise<unknown>;
  message: string;
  /** Going here keeps the work on screen. */
  stays: (place: Place) => boolean;
  /** Submitting this form should wait or ask first. */
  holdsForm: (form: HTMLFormElement) => boolean;
  back?: boolean;
}) {
  const isUnsaved = useEffectEvent(unsaved), settled = useEffectEvent(settle), staysOn = useEffectEvent(stays), holds = useEffectEvent(holdsForm);
  const ask = useEffectEvent(() => window.confirm(message));

  useEffect(() => {
    const ready = async () => {
      if (isUnsaved()) await Promise.race([settled(), new Promise((done) => setTimeout(done, WAIT_MS))]);
      return !isUnsaved() || ask();
    };
    let passing = false;
    const holdThen = async (event: Event, go: () => void) => {
      event.preventDefault(); event.stopImmediatePropagation();
      if (await ready()) { passing = true; try { go(); } finally { passing = false; } }
    };
    const onClick = (event: MouseEvent) => {
      if (passing || !isUnsaved() || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.target === "_blank" || link.dataset.staysOnPage !== undefined) return;
      if (link.origin === location.origin && staysOn(link)) return;
      void holdThen(event, () => { if (link.isConnected) link.click(); else location.assign(link.href); });
    };
    const onSubmit = (event: SubmitEvent) => {
      const form = event.target as HTMLFormElement;
      if (passing || !isUnsaved() || !holds(form)) return;
      const button = event.submitter;
      void holdThen(event, () => { if (form.isConnected) form.requestSubmit(button?.isConnected ? button : undefined); });
    };
    const onUnload = (event: BeforeUnloadEvent) => { if (isUnsaved()) event.preventDefault(); };

    // Back has already changed the address when we hear about it. To stay, put this page's own history
    // entry back, using the browser's pushState: Next's version would attach the page we came from.
    let here = { state: history.state as unknown, url: location.href };
    const remember = () => { here = { state: history.state, url: location.href }; };
    const onBack = (event: PopStateEvent) => {
      if (!isUnsaved() || staysOn(location)) { remember(); return; }
      if (ask()) return;
      event.stopImmediatePropagation();
      History.prototype.pushState.call(history, here.state, "", here.url);
    };

    window.addEventListener("click", onClick, true);
    window.addEventListener("submit", onSubmit, true);
    window.addEventListener("beforeunload", onUnload);
    if (back) {
      window.addEventListener("popstate", onBack, true);
      window.addEventListener("input", remember, true);
      window.addEventListener("click", remember, true);
    }
    const release = guardLeaving(ready);
    return () => {
      release();
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("popstate", onBack, true);
      window.removeEventListener("input", remember, true);
      window.removeEventListener("click", remember, true);
    };
  }, [back]);
}
