import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { requiresPhoneVerification } from "@/lib/profile-phone-verification";

export const APP_SESSION_COOKIE = "fitzone_app_session";
const APP_SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

type AppRole = "member" | "admin" | "staff" | "trainer" | "accountant" | "contracts_manager" | "head_coach" | "nutritionist";

type AppSessionPayload = {
  id: string;
  email: string;
  name: string;
  role: AppRole;
  exp: number;
};

function getSessionSecret() {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV !== "production") return "fitzone-app-dev-secret";
  throw new Error("AUTH_SECRET is required in production");
}

function encodeBase64Url(value: string) {
  return Buffer.from(value, "utf8").toString("base64url");
}

function decodeBase64Url(value: string) {
  return Buffer.from(value, "base64url").toString("utf8");
}

function sign(value: string) {
  return createHmac("sha256", getSessionSecret()).update(value).digest("base64url");
}

export function createAppSessionToken(payload: Omit<AppSessionPayload, "exp">) {
  const fullPayload: AppSessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + APP_SESSION_TTL_SECONDS,
  };

  const encodedPayload = encodeBase64Url(JSON.stringify(fullPayload));
  return `${encodedPayload}.${sign(encodedPayload)}`;
}

export function parseAppSessionToken(token?: string | null): AppSessionPayload | null {
  if (!token) return null;

  const [encodedPayload, signature] = token.split(".");
  if (!encodedPayload || !signature) return null;

  const expectedSignature = sign(encodedPayload);
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expectedSignature);

  if (actualBuffer.length !== expectedBuffer.length || !timingSafeEqual(actualBuffer, expectedBuffer)) {
    return null;
  }

  try {
    const payload = JSON.parse(decodeBase64Url(encodedPayload)) as AppSessionPayload;
    if (!payload?.id || !payload?.email || !payload?.role || !payload?.exp) return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function getAppSession() {
  const cookieStore = await cookies();
  return parseAppSessionToken(cookieStore.get(APP_SESSION_COOKIE)?.value ?? null);
}

export function getAppSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: APP_SESSION_TTL_SECONDS,
  };
}

// TODO(security): move to DB-backed session invalidation so compromised tokens can be revoked server-side.

/**
 * The signed-in customer/staff user.
 * A customer (role "member") whose mobile isn't verified is treated as signed out everywhere, so no
 * account data or action is reachable until she verifies it (owner's rule, h69). Only the screens that
 * let her verify — and the session check — pass `{ allowUnverifiedPhone: true }`.
 */
export async function getCurrentAppUser(options?: { allowUnverifiedPhone?: boolean }) {
  try {
    const appSession = await getAppSession();
    if (!appSession) return null;

    const user = {
      id: appSession.id,
      email: appSession.email,
      name: appSession.name ?? "",
      role: appSession.role,
    };
    if (appSession.role !== "member" || options?.allowUnverifiedPhone) return user;

    const row = await db.user.findUnique({
      where: { id: appSession.id },
      select: { role: true, createdAt: true, phone: true, verifiedPhone: true, phoneVerifiedAt: true },
    });
    if (!row) return null;
    if (requiresPhoneVerification(row)) return null;
    return user;
  } catch (error) {
    console.error("[APP_SESSION_USER]", error);
    return null;
  }
}
