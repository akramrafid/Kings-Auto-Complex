import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "kac_session";

const PUBLIC_PATHS = ["/login", "/favicon.ico"];

// A website can point its own name at 127.0.0.1 (DNS rebinding) and then call this app as if it were
// the same site. Its name still shows in the Host header, so only this PC's own names are served.
const LOCAL_HOSTS = ["127.0.0.1", "localhost"];

export function proxy(request: NextRequest) {
  const host = request.headers.get("host")?.replace(/:\d+$/, "") ?? "";
  if (!LOCAL_HOSTS.includes(host)) {
    return new NextResponse("Open this app at http://127.0.0.1:3000", { status: 400 });
  }

  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/images") ||
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  ) {
    return NextResponse.next();
  }

  const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;
  if (!sessionToken || sessionToken.length < 32) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/") {
      loginUrl.searchParams.set("next", pathname + request.nextUrl.search);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|images/).*)"],
};
