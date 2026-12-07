import NextAuth from "next-auth";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { authConfig } from "./auth.config";
import { legacyHostRedirect } from "./lib/navigation/legacy-host";

const authProxy = NextAuth(authConfig).auth as unknown as (request: NextRequest, event: NextFetchEvent) => Promise<Response | undefined>;

export default function proxy(request: NextRequest, event: NextFetchEvent) {
  // Old address (printed QR codes, bookmarks) → same page on angryshallot.com.
  // Temporary (307) while the move settles, so browsers don't cache it for good.
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const moved = legacyHostRedirect(request.url, host, process.env.APP_BASE_URL);
  if (moved) return NextResponse.redirect(moved, 307);
  return authProxy(request, event);
}

export const config = {
  // Run on all routes except Next internals, the auth API, and static assets.
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico)$).*)"],
};
