import { describe, expect, it } from "vitest";
import { validateVoiceAudio } from "@/lib/ai-coach/voice/audio-validation";
import { maxVoiceSeconds } from "@/lib/ai-coach/voice/config";

function audioFile(bytes: number[], type = "audio/webm"): File {
  return new Blob([new Uint8Array(bytes)], { type }) as File;
}

const ebml = [0x1a, 0x45, 0xdf, 0xa3, 0x42, 0x86];

describe("B125 voice upload validation safety", () => {
  it("rejects an empty recording", async () => {
    expect(await validateVoiceAudio(audioFile([]))).toMatchObject({
      ok: false,
      error: "empty",
    });
  });

  it("rejects an unsupported MIME type", async () => {
    expect(
      await validateVoiceAudio(audioFile(ebml, "text/plain")),
    ).toMatchObject({ ok: false, error: "type" });
  });

  it("rejects a malformed recording signature", async () => {
    expect(
      await validateVoiceAudio(audioFile([1, 2, 3, 4, 5, 6])),
    ).toMatchObject({ ok: false, error: "signature" });
  });

  it("rejects duration below the minimum", async () => {
    expect(
      await validateVoiceAudio(audioFile(ebml), 249),
    ).toMatchObject({ ok: false, error: "duration" });
  });

  it("rejects duration above the configured maximum", async () => {
    const limitMs = maxVoiceSeconds() * 1000;
    expect(
      await validateVoiceAudio(audioFile(ebml), limitMs + 1),
    ).toMatchObject({ ok: false, error: "duration" });
  });

  it("recognizes the EBML header with valid declared duration", async () => {
    expect(
      await validateVoiceAudio(audioFile(ebml), 1000),
    ).toMatchObject({ ok: true });
  });
});