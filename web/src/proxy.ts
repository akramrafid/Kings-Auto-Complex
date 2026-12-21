import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "kac_session";

const PUBLIC_PATHS = ["/login", "/favicon.ico"];

// Locally, a website can point its own name at 127.0.0.1 (DNS rebinding) and then call this app as if it were
// the same site. Its name still shows in the Host header, so local mode serves only this PC's own names.
// On Vercel (VERCEL=1), Vercel's edge router restricts requests to the project's assigned domains,
// and ALLOWED_HOSTS (comma-separated) can optionally restrict accepted hostnames even further.
const LOCAL_HOSTS = ["127.0.0.1", "localhost"];

function isAllowedHost(host: string): boolean {
  const cleanHost = host.trim().toLowerCase();
  if (!cleanHost) return false;

  const configured = process.env.ALLOWED_HOSTS?.split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (configured && configured.length > 0) {
    return configured.includes(cleanHost);
  }

  if (process.env.VERCEL === "1") {
    return true;
  }

  return LOCAL_HOSTS.includes(cleanHost);
}

export function proxy(request: NextRequest) {
  const host = request.headers.get("host")?.replace(/:\d+$/, "") ?? "";
  if (!isAllowedHost(host)) {
    return new NextResponse("Open this app at http://127.0.0.1:3000", { status: 400 });
  }

  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/images") ||
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  ) {
    const response = NextResponse.next();
  if (pathname.startsWith("/api/")) {
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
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

  const response = NextResponse.next();
  if (pathname.startsWith("/api/")) {
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|images/).*)"],
};
