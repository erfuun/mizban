import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const backendOrigin = process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:8000";
  const target = new URL(request.nextUrl.pathname + request.nextUrl.search, backendOrigin);
  return NextResponse.rewrite(target);
}

export const config = {
  matcher: ["/api/v1/:path*", "/media/:path*", "/billing/sandbox/:path*"],
};
