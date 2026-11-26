import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { classifyRealtimeResponseOutcome as classify } from "@/lib/ai-coach/realtime-response-outcome";

describe("AI Coach realtime response outcome", () => {
  it("accepts completed responses containing audio", () => {
    expect(classify({
      status: "completed",
      hasAudioOutput: true,
      hadToolCall: false,
    })).toBe("success");
  });

  it("preserves successful tool-call-only responses", () => {
    expect(classify({
      status: "completed",
      hasAudioOutput: false,
      hadToolCall: true,
    })).toBe("success");
  });

  it("distinguishes completed responses without audio", () => {
    expect(classify({
      status: "completed",
      hasAudioOutput: false,
      hadToolCall: false,
    })).toBe("completed_without_audio");
  });

  it("does not treat cancellation as provider failure", () => {
    expect(classify({
      status: "cancelled",
      hasAudioOutput: false,
      hadToolCall: false,
    })).toBe("cancelled");
  });

  it("distinguishes incomplete and failed responses", () => {
    expect(classify({
      status: "incomplete",
      hasAudioOutput: false,
      hadToolCall: false,
    })).toBe("incomplete");

    expect(classify({
      status: "failed",
      hasAudioOutput: false,
      hadToolCall: false,
    })).toBe("failed");
  });

  it("does not invent success for an unknown empty response", () => {
    expect(classify({
      hasAudioOutput: false,
      hadToolCall: false,
    })).toBe("unknown_without_audio");
  });

  it("uses actual response status in the voice client", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/components/LiveChatWidget.tsx"),
      "utf8",
    );
    expect(source).toContain("status: data.response?.status");
    expect(source).toContain("classifyRealtimeResponseOutcome({");
    expect(source).toContain('outcome === "completed_without_audio"');
    expect(source).toContain('outcome === "failed"');
  });
});