import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

describe("sendPush (FCM HTTP v1, no extra packages)", () => {
  const original = globalThis.fetch;
  afterAll(() => { globalThis.fetch = original; });

  it("gets an access token with a signed JWT, then sends to the orders channel", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const dir = mkdtempSync(join(tmpdir(), "fcm-"));
    const file = join(dir, "sa.json");
    writeFileSync(file, JSON.stringify({ project_id: "fitzone-8c275", client_email: "x@fitzone-8c275.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) }));
    process.env.FIREBASE_SERVICE_ACCOUNT_FILE = file;
    const calls: Array<{ url: string; body: string }> = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), body: String(init?.body ?? "") });
      if (String(url).includes("oauth2")) return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      if (String(init?.body).includes("dead-token-xxxxxxxxxxxx")) return new Response(JSON.stringify({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }), { status: 404 });
      return new Response("{}", { status: 200 });
    }) as typeof fetch;

    const { sendPush } = await import("@/lib/fcm");
    expect(await sendPush("good-token-xxxxxxxxxxxx", "🔔 طلب", "تحصيل 160 ج", { type: "offer" })).toBe("sent");
    expect(calls[0].url).toContain("oauth2.googleapis.com/token");
    expect(calls[0].body).toContain("grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer");
    expect(calls[1].url).toBe("https://fcm.googleapis.com/v1/projects/fitzone-8c275/messages:send");
    const msg = JSON.parse(calls[1].body).message;
    expect(msg.android.notification.channel_id).toBe("orders");
    expect(msg.data.type).toBe("offer");
    // Token reused (no second oauth call); a dead device token is reported as invalid.
    expect(await sendPush("dead-token-xxxxxxxxxxxx", "t", "b")).toBe("invalid_token");
    expect(calls.filter((c) => c.url.includes("oauth2")).length).toBe(1);
  });
});
