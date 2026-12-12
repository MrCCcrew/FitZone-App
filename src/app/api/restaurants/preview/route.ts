import { NextResponse } from "next/server";
import { getAppBaseUrl } from "@/lib/oauth";
import { isPreviewKey, PREVIEW_COOKIE, previewCookieFor } from "@/lib/restaurants/settings";

export const dynamic = "force-dynamic";

/**
 * The private preview link: /api/restaurants/preview?key=…  remembers this browser for two weeks and opens
 * the restaurants page, even while the section is hidden. ?off=1 ends the preview in this browser.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  // Redirect to the public site address (behind the proxy req.url is the internal one).
  const base = getAppBaseUrl();
  const home = new URL("/", base);
  if (url.searchParams.get("off") === "1") {
    const res = NextResponse.redirect(home);
    res.cookies.set(PREVIEW_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  }
  const key = url.searchParams.get("key")?.trim() ?? "";
  if (!(await isPreviewKey(key))) return NextResponse.redirect(home);
  const cookie = await previewCookieFor(key);
  const res = NextResponse.redirect(new URL("/?page=restaurants", base));
  res.cookies.set(cookie.name, cookie.value, {
    path: "/",
    maxAge: cookie.maxAge,
    httpOnly: true,
    sameSite: "lax",
    secure: home.protocol === "https:",
  });
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
