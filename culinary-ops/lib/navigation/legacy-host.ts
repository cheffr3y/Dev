// The app moved from foxtownhq.thecatmeows.com to angryshallot.com (ROADMAP D.1).
// Printed QR codes and bookmarks still use the old address, so the old host stays
// attached to the app and every request to it is sent to the same path on the new one.
export const LEGACY_HOSTS = ["foxtownhq.thecatmeows.com"];

/** Where a request on a legacy host should go, or null to serve it here. */
export function legacyHostRedirect(requestUrl: string, host: string | null, publicOrigin: string | undefined): URL | null {
  if (!host || !publicOrigin) return null;
  const hostname = host.split(",")[0].trim().toLowerCase().replace(/:\d+$/, "");
  if (!LEGACY_HOSTS.includes(hostname)) return null;
  let target: URL;
  try { target = new URL(publicOrigin); } catch { return null; }
  if (target.hostname.toLowerCase() === hostname) return null;
  const incoming = new URL(requestUrl);
  return new URL(`${incoming.pathname}${incoming.search}`, target.origin);
}
