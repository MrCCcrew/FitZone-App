import { describe, expect, it } from "vitest";
import { resolveCoachMemoryView } from "@/lib/ai-coach/coach-memory-view";

describe("B133 coach memory view state", () => {
  it("shows loading while GET is pending", () => {
    expect(resolveCoachMemoryView({
      loading: true, loadFailed: false, authenticated: true,
    })).toBe("loading");
  });

  it("shows consent controls after successful authenticated load", () => {
    expect(resolveCoachMemoryView({
      loading: false, loadFailed: false, authenticated: true,
    })).toBe("consent");
  });

  it("shows login state after HTTP 401", () => {
    expect(resolveCoachMemoryView({
      loading: false, loadFailed: false, authenticated: false,
    })).toBe("login");
  });

  it("hides consent controls when GET fails with 503 or network error", () => {
    expect(resolveCoachMemoryView({
      loading: false, loadFailed: true, authenticated: true,
    })).toBe("unavailable");
  });

  it("returns to consent state after successful retry", () => {
    expect(resolveCoachMemoryView({
      loading: false, loadFailed: false, authenticated: true,
    })).toBe("consent");
  });
});
