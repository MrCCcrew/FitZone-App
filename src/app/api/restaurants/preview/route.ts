import { NextResponse } from "next/server";
import { isPreviewKey, PREVIEW_COOKIE, previewCookieFor } from "@/lib/restaurants/settings";

export const dynamic = "force-dynamic";

/**
 * The private preview link: /api/restaurants/preview?key=…  remembers this browser for two weeks and opens
 * the restaurants page, even while the section is hidden. ?off=1 ends the preview in this browser.
 * Redirects are relative, so the browser stays on the address it opened (the site, or a test address
 * like preview.fitzoneland.com) — behind the proxy req.url is the internal one.
 */
function go(path: string) {
  const res = new NextResponse(null, { status: 307, headers: { Location: path, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  return res;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  if (url.searchParams.get("off") === "1") {
    const res = go("/");
    res.cookies.set(PREVIEW_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  }
  const key = url.searchParams.get("key")?.trim() ?? "";
  if (!(await isPreviewKey(key))) return go("/");
  const cookie = await previewCookieFor(key);
  const res = go("/?page=restaurants");
  res.cookies.set(cookie.name, cookie.value, {
    path: "/",
    maxAge: cookie.maxAge,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}
