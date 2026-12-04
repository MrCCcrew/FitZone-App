import { describe, it, expect, vi } from "vitest";
vi.mock("@/lib/db", () => ({ db: {} }));
import { cleanSdp, normalizeIce } from "@/lib/courier-calls";

describe("call descriptions", () => {
  it("accepts a browser audio offer and normalises line ends", () => {
    const sdp = "v=0\no=- 1 2 IN IP4 127.0.0.1\ns=-\nt=0 0\nm=audio 9 UDP/TLS/RTP/SAVPF 111\n";
    expect(cleanSdp(sdp)).toBe(sdp.replace(/\n/g, "\r\n"));
  });
  it("refuses junk, video-only and huge text", () => {
    expect(cleanSdp("hello")).toBeNull();
    expect(cleanSdp("v=0\r\nm=video 9 RTP 96\r\n")).toBeNull();
    expect(cleanSdp("v=0\r\nm=audio 9\r\n" + "a".repeat(40000))).toBeNull();
    expect(cleanSdp(42)).toBeNull();
  });
});

describe("TURN servers", () => {
  it("takes Cloudflare's object or list and drops port 53", () => {
    const one = normalizeIce({ urls: ["stun:stun.cloudflare.com:3478", "turn:turn.cloudflare.com:53?transport=udp", "turns:turn.cloudflare.com:443?transport=tcp"], username: "u", credential: "c" });
    expect(one).toEqual([{ urls: ["stun:stun.cloudflare.com:3478", "turns:turn.cloudflare.com:443?transport=tcp"], username: "u", credential: "c" }]);
    expect(normalizeIce([{ urls: "stun:a:3478" }, { nope: 1 }, null])).toEqual([{ urls: ["stun:a:3478"] }]);
    expect(normalizeIce(undefined)).toEqual([]);
  });
});
