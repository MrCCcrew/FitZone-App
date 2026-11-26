import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describeRealtimeFailure } from "@/lib/ai-coach/realtime-failure";

describe("AI Coach realtime diagnostics", () => {
  it("recognizes exhausted quota", () => {
    const result = describeRealtimeFailure("VOICE_QUOTA_EXHAUSTED");
    expect(result.stage).toBe("quota");
    expect(result.code).toBe("VOICE_QUOTA_EXHAUSTED");
  });

  it("recognizes throttling", () => {
    expect(describeRealtimeFailure("REALTIME_SESSION_HTTP_429").code)
      .toBe("REALTIME_RATE_LIMITED");
  });

  it("distinguishes configuration and connection failure", () => {
    expect(describeRealtimeFailure("REALTIME_NOT_CONFIGURED").stage)
      .toBe("session");
    expect(describeRealtimeFailure("REALTIME_SDP_HTTP_503").stage)
      .toBe("connection");
    expect(describeRealtimeFailure("REALTIME_SDP_HTTP_403").code)
      .toBe("REALTIME_CONNECTION_REJECTED");
  });

  it("does not expose arbitrary provider errors or secrets", () => {
    const secret = "Bearer sensitive-provider-secret";
    const result = describeRealtimeFailure(secret);
    expect(result.code).toBe("REALTIME_UNAVAILABLE");
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it("uses sanitized errors in the actual UI", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/components/LiveChatWidget.tsx"),
      "utf8",
    );
    expect(source).toContain("tokenData.errorCode ||");
    expect(source).toContain("describeRealtimeFailure(");
    expect(source).toContain("failure.ar, failure.en");
  });
});