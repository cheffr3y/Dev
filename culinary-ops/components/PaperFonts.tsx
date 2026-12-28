"use client";

import { useEffect } from "react";

/**
 * Printed pages use typefaces the screen no longer does. A browser only fetches a font once something
 * uses it, which for Ctrl+P is too late, so they are readied as soon as the page is quiet.
 */
export function PaperFonts() {
  useEffect(() => {
    const timer = setTimeout(() => document.fonts.forEach((face) => { if (face.status === "unloaded") face.load().catch(() => {}); }), 1000);
    return () => clearTimeout(timer);
  }, []);
  return null;
}
