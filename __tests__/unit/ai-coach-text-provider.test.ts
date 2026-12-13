import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatText, currentTextProvider, extractJsonObject, runWithTextProvider } from "@/lib/ai-coach/text-provider";

let calls: string[];
let anthropicStatus: number;
let anthropicText: string;

beforeEach(() => {
  calls = []; anthropicStatus = 200; anthropicText = "أهلاً يا قمر";
  vi.stubEnv("OPENAI_API_KEY", "sk-openai-test");
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-" + "x".repeat(40));
  vi.stubEnv("AI_TEXT_PROVIDER", "");
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    calls.push(url);
    if (url.includes("anthropic")) {
      const body = JSON.parse(String(init?.body));
      expect((init?.headers as Record<string, string>)["anthropic-version"]).toBe("2023-06-01");
      expect(body.model).toBe("claude-haiku-5-5");
      return Promise.resolve(new Response(JSON.stringify({ content: [{ type: "text", text: anthropicText }] }), { status: anthropicStatus }));
    }
    return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: "openai reply" } }] }), { status: 200 }));
  }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const input = { system: "s", user: "u", maxTokens: 50, temperature: 0, json: false, timeoutMs: 5000 };

describe("AI coach text provider", () => {
  it("defaults to OpenAI (nothing changes unless switched)", async () => {
    expect(currentTextProvider()).toBe("openai");
    expect(await chatText(input)).toBe("openai reply");
    expect(calls.every((u) => u.includes("openai"))).toBe(true);
  });
  it("uses Claude when the server setting says so", async () => {
    vi.stubEnv("AI_TEXT_PROVIDER", "anthropic");
    expect(await chatText(input)).toBe("أهلاً يا قمر");
    expect(calls).toHaveLength(1);
  });
  it("falls back to OpenAI when Claude fails", async () => {
    vi.stubEnv("AI_TEXT_PROVIDER", "anthropic"); anthropicStatus = 529;
    expect(await chatText(input)).toBe("openai reply");
    expect(calls.map((u) => u.includes("anthropic") ? "a" : "o")).toEqual(["a", "o"]);
  });
  it("stays on OpenAI if Claude is chosen but no key is saved", async () => {
    vi.stubEnv("AI_TEXT_PROVIDER", "anthropic"); vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(currentTextProvider()).toBe("openai");
  });
  it("admin preview overrides only inside its own request", async () => {
    const out = await runWithTextProvider("anthropic", () => chatText(input));
    expect(out).toBe("أهلاً يا قمر");
    expect(currentTextProvider()).toBe("openai");
  });
  it("pulls the JSON object out of a Claude answer", async () => {
    vi.stubEnv("AI_TEXT_PROVIDER", "anthropic"); anthropicText = "Here: ```json\n{\"intent\":\"offers\"}\n```";
    expect(await chatText({ ...input, json: true })).toBe('{"intent":"offers"}');
    expect(extractJsonObject("no json")).toBeNull();
  });
});
