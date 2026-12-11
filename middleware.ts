import { NextResponse, type NextRequest } from "next/server";
import { verifyAccessToken } from "@/lib/auth/access-token";
import { ACCESS_COOKIE } from "@/lib/auth/cookie-names";

const PUBLIC_PATHS = ["/login"];
const CHANGE_PASSWORD_PATH = "/account/change-password";

/**
 * Redirect-only, per docs/ARCHITECTURE.md section 4: this never decides
 * whether a signed-in user is allowed to do something, only whether
 * they're signed in at all. requireAdmin/requireFundMember, called by
 * each handler and server action, do the real authorization.
 *
 * Known limitation: this only checks the access token (15 min). If it's
 * expired but the refresh token is still good, the user is bounced to
 * /login for a full sign-in rather than silently refreshed; middleware
 * refreshing tokens itself would add real complexity for a case the
 * product spec doesn't call out, so it's left as-is for v1.
 */
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (PUBLIC_PATHS.some((path) => pathname.startsWith(path))) {
    return NextResponse.next();
  }

  const token = req.cookies.get(ACCESS_COOKIE)?.value;
  const session = token ? await verifyAccessToken(token) : null;

  if (!session) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  if (session.mustChangePassword && pathname !== CHANGE_PASSWORD_PATH) {
    const url = req.nextUrl.clone();
    url.pathname = CHANGE_PASSWORD_PATH;
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
