import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { UnauthorizedError, ForbiddenError } from "@/lib/http/errors";
import { ACCESS_TOKEN_TTL_SECONDS, REFRESH_TOKEN_TTL_MS, verifyAccessToken, type AccessTokenPayload } from "./tokens";
import { ACCESS_COOKIE, REFRESH_COOKIE } from "./cookie-names";

export { ACCESS_COOKIE, REFRESH_COOKIE };

const baseCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "strict" as const,
  path: "/",
};

export async function setSessionCookies(accessToken: string, refreshToken: string): Promise<void> {
  const store = await cookies();
  store.set(ACCESS_COOKIE, accessToken, { ...baseCookieOptions, maxAge: ACCESS_TOKEN_TTL_SECONDS });
  store.set(REFRESH_COOKIE, refreshToken, { ...baseCookieOptions, maxAge: REFRESH_TOKEN_TTL_MS / 1000 });
}

export async function setAccessCookie(accessToken: string): Promise<void> {
  const store = await cookies();
  store.set(ACCESS_COOKIE, accessToken, { ...baseCookieOptions, maxAge: ACCESS_TOKEN_TTL_SECONDS });
}

export async function clearSessionCookies(): Promise<void> {
  const store = await cookies();
  store.delete(ACCESS_COOKIE);
  store.delete(REFRESH_COOKIE);
}

export async function getRefreshCookie(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(REFRESH_COOKIE)?.value;
}

/** Works in both route handlers and server actions; next/headers cookies() supports both. */
export async function getSession(): Promise<AccessTokenPayload | null> {
  const store = await cookies();
  const token = store.get(ACCESS_COOKIE)?.value;
  if (!token) return null;
  return verifyAccessToken(token);
}

export async function requireUser(): Promise<AccessTokenPayload> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  return session;
}

export async function requireAdmin(): Promise<AccessTokenPayload> {
  const session = await requireUser();
  if (session.role !== "Admin") throw new ForbiddenError();
  return session;
}

/** An Admin is implicitly a member of every fund (docs/adr/0007). */
export async function requireFundMember(fundId: string): Promise<AccessTokenPayload> {
  const session = await requireUser();
  if (session.role === "Admin") return session;

  const membership = await prisma.fundMember.findUnique({
    where: { fundId_userId: { fundId, userId: session.sub } },
  });
  if (!membership) throw new ForbiddenError();
  return session;
}
