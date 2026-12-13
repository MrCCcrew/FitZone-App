import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";

/**
 * Which AI writes the coach's TEXT (reading the question + phrasing the reply). Voice is not here: it stays on OpenAI.
 *
 * - AI_TEXT_PROVIDER=openai (default) | anthropic. Unset = OpenAI, exactly as before.
 * - With "anthropic", any Claude error falls back to OpenAI inside the same time budget.
 * - An admin can try Claude on the live site for HIS OWN chats only (preview cookie) while customers keep OpenAI.
 */

export type TextProvider = "openai" | "anthropic";
const store = new AsyncLocalStorage<{ provider: TextProvider }>();

export const AI_PROVIDER_PREVIEW_COOKIE = "fz_ai_text_preview";

export function anthropicConfigured() {
  return (process.env.ANTHROPIC_API_KEY?.trim().length ?? 0) > 20;
}
export function openaiConfigured() {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

export function runWithTextProvider<T>(provider: TextProvider, fn: () => Promise<T>): Promise<T> {
  return store.run({ provider }, fn);
}

export function currentTextProvider(): TextProvider {
  const override = store.getStore()?.provider;
  if (override === "anthropic" && anthropicConfigured()) return "anthropic";
  if (override === "openai") return "openai";
  return process.env.AI_TEXT_PROVIDER?.trim() === "anthropic" && anthropicConfigured() ? "anthropic" : "openai";
}

/** Cookie value for the admin preview: tied to the admin id and the key, so it can't be forged or reused by a customer. */
export function previewCookieValue(adminId: string) {
  const secret = process.env.GUEST_CHECKOUT_SIGNING_SECRET || process.env.ANTHROPIC_API_KEY || "";
  return createHash("sha256").update(`ai-text-preview:${adminId}:${secret}`).digest("hex");
}

type ChatInput = {
  system: string;
  user: string;
  maxTokens: number;
  temperature: number;
  json: boolean;
  timeoutMs: number;
};

async function callOpenAI(input: ChatInput, signal: AbortSignal): Promise<string | null> {
  if (!openaiConfigured()) return null;
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    signal,
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      temperature: input.temperature,
      max_tokens: input.maxTokens,
      ...(input.json ? { response_format: { type: "json_object" } } : {}),
      messages: [
        { role: "system", content: input.system },
        { role: "user", content: input.user },
      ],
    }),
  });
  if (!response.ok) return null;
  const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return data.choices?.[0]?.message?.content?.trim() || null;
}

/** First {...} block of a model answer (Claude may wrap JSON in a sentence or a code fence). */
export function extractJsonObject(text: string): string | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  return text.slice(start, end + 1);
}

async function callAnthropic(input: ChatInput, signal: AbortSignal): Promise<string | null> {
  if (!anthropicConfigured()) return null;
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!.trim(),
      "anthropic-version": "2023-06-01",
    },
    signal,
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL?.trim() || "claude-haiku-5-5",
      max_tokens: input.maxTokens,
      temperature: input.temperature,
      system: input.json ? `${input.system}\nAnswer with the JSON object only, no other text.` : input.system,
      messages: [{ role: "user", content: input.user }],
    }),
  });
  if (!response.ok) {
    console.warn("[AI_TEXT_ANTHROPIC]", { status: response.status });
    return null;
  }
  const data = (await response.json()) as { content?: Array<{ type?: string; text?: string }> };
  const text = (data.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("").trim();
  if (!text) return null;
  return input.json ? extractJsonObject(text) : text;
}

/** One text completion with the chosen provider; Claude failures fall back to OpenAI in the time left. */
export async function chatText(input: ChatInput): Promise<string | null> {
  const started = Date.now();
  const provider = currentTextProvider();
  if (provider === "anthropic") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), input.timeoutMs);
    try {
      const out = await callAnthropic(input, controller.signal);
      if (out) return out;
    } catch (error) {
      console.warn("[AI_TEXT_ANTHROPIC]", { error: error instanceof Error ? error.name : "unknown" });
    } finally {
      clearTimeout(timer);
    }
    const left = input.timeoutMs - (Date.now() - started);
    if (left < 1200) return null;
    console.warn("[AI_TEXT_PROVIDER]", { fallback: "openai" });
    const controller2 = new AbortController();
    const timer2 = setTimeout(() => controller2.abort(), left);
    try {
      return await callOpenAI(input, controller2.signal);
    } catch {
      return null;
    } finally {
      clearTimeout(timer2);
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs);
  try {
    return await callOpenAI(input, controller.signal);
  } finally {
    clearTimeout(timer);
  }
}
