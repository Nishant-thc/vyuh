import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PUBLIC_PATHS = [
  "/signup",
  "/login",
  "/demo",
  "/share",
  "/client-connect",
  "/.well-known",
  "/mcp",
];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (process.env.DEMO_INSTANT === "true" && pathname === "/") {
    return NextResponse.rewrite(new URL("/demo", request.url));
  }

  // Client links get a clean page: no agency navigation, sign-in prompts or assistant.
  if (pathname.startsWith("/share/")) {
    const headers = new Headers(request.headers);
    headers.set("x-vyuh-client-view", "1");
    return NextResponse.next({ request: { headers } });
  }

  // Allow Next internals, static files, and API routes (API routes enforce their own auth/RBAC)
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname === "/favicon.ico" ||
    pathname.includes(".")
  ) {
    return NextResponse.next();
  }

  const isStagingPreview =
    process.env.VERCEL_GIT_COMMIT_REF === "staging" ||
    process.env.STAGING_OPEN_ACCESS === "true";

  const hasSession = Boolean(request.cookies.get("o_plus_session")?.value);
  const isPublic = PUBLIC_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );

  if (!isStagingPreview && !hasSession && !isPublic) {
    const url = new URL("/signup", request.url);
    return NextResponse.redirect(url);
  }

  if (hasSession && (pathname === "/signup" || pathname === "/login")) {
    const nextParam = request.nextUrl.searchParams.get("next");
    const target =
      nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//")
        ? nextParam
        : "/";
    const url = new URL(target, request.url);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
