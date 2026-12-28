export function safeReturnTo(raw: unknown) {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//") || /[\\\r\n]/.test(raw)) return "/";
  const url = new URL(raw, "https://mise.invalid");
  // Neither of these is a place to land after signing in: one is this page, the other signs you out.
  if (url.origin !== "https://mise.invalid" || url.pathname.startsWith("/login") || url.pathname.startsWith("/session-ended")) return "/";
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Where a signed-out request goes: the login page, remembering the page that was asked for. */
export function loginPath(pathname: string, search = "") {
  const params = new URLSearchParams(search);
  params.delete("_rsc"); // Next adds this when a link is followed inside the app
  const query = params.toString();
  const returnTo = pathname.startsWith("/api/") ? "/" : safeReturnTo(`${pathname}${query ? `?${query}` : ""}`);
  return returnTo === "/" ? "/login" : `/login?returnTo=${encodeURIComponent(returnTo)}`;
}
