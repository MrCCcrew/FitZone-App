import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "../../middleware";

const req = (path: string, headers: Record<string, string>) =>
  new NextRequest(`https://fitzoneland.com${path}`, { method: "POST", headers: { host: "fitzoneland.com", ...headers } });

describe("middleware origin check", () => {
  it("lets the courier app through with its header and no origin", () => {
    expect(middleware(req("/api/courier/auth/send", { "x-fz-courier-app": "1" })).status).toBe(200);
  });
  it("still blocks courier calls with no origin and no header", () => {
    expect(middleware(req("/api/courier/auth/send", {})).status).toBe(403);
  });
  it("still blocks other sites", () => {
    expect(middleware(req("/api/courier/state", { origin: "https://evil.example" })).status).toBe(403);
  });
  it("header does not open admin routes", () => {
    expect(middleware(req("/api/admin/orders", { "x-fz-courier-app": "1" })).status).toBe(403);
  });
  it("same site still works", () => {
    expect(middleware(req("/api/courier/state", { origin: "https://fitzoneland.com" })).status).toBe(200);
  });
});
