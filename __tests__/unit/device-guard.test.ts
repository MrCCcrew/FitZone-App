import { beforeEach, describe, expect, it, vi } from "vitest";

const { userDevice, user } = vi.hoisted(() => ({
  userDevice: { findFirst: vi.fn(), upsert: vi.fn() },
  user: { findFirst: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db: { userDevice, user } }));

import { buildDeviceSignals, deviceHasCustomerAccount, recordUserDevice } from "@/lib/device-guard";

describe("one device = one customer account", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userDevice.findFirst.mockResolvedValue(null);
    user.findFirst.mockResolvedValue(null);
    userDevice.upsert.mockResolvedValue({});
  });

  it("builds hashes and drops unusable values", () => {
    const s = buildDeviceSignals({ deviceId: "ABC", hardware: "hw1|390x844", ip: "1.2.3.4" });
    expect(s.idHash).toBeTruthy();
    expect(s.hwHash).toBeTruthy();
    expect(s.ipHash).toBeTruthy();
    expect(buildDeviceSignals({ deviceId: "abc" }).idHash).toBe(s.idHash); // case-insensitive id
    const bad = buildDeviceSignals({ deviceId: "x".repeat(101), hardware: 5, ip: "unknown" });
    expect(bad).toEqual({ idHash: null, hwHash: null, ipHash: null });
  });

  it("blocks when a customer used the same browser id (new table or old registration hash)", async () => {
    const s = buildDeviceSignals({ deviceId: "d1", hardware: "hw", ip: "1.1.1.1" });
    expect(await deviceHasCustomerAccount(s)).toBe(false);
    userDevice.findFirst.mockResolvedValueOnce({ id: "x" });
    expect(await deviceHasCustomerAccount(s)).toBe(true);
    user.findFirst.mockResolvedValueOnce({ id: "u" });
    expect(await deviceHasCustomerAccount(s)).toBe(true);
    const where = userDevice.findFirst.mock.calls[0][0].where;
    expect(where).toMatchObject({ kind: "id", hash: s.idHash, user: { role: "member" } });
  });

  it("hardware signature counts only with the same network, recently", async () => {
    const s = buildDeviceSignals({ deviceId: "new-private-window", hardware: "hw", ip: "1.1.1.1" });
    userDevice.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "hw" });
    expect(await deviceHasCustomerAccount(s)).toBe(true);
    const where = userDevice.findFirst.mock.calls[1][0].where;
    expect(where).toMatchObject({ kind: "hw", hash: s.hwHash, ipHash: s.ipHash });
    expect(where.lastSeenAt.gte).toBeInstanceOf(Date);

    vi.clearAllMocks();
    userDevice.findFirst.mockResolvedValue(null);
    user.findFirst.mockResolvedValue(null);
    const noIp = buildDeviceSignals({ deviceId: "x", hardware: "hw", ip: "unknown" });
    await deviceHasCustomerAccount(noIp);
    expect(userDevice.findFirst).toHaveBeenCalledTimes(1); // no hardware lookup without a network address
  });

  it("records both signals for the account", async () => {
    await recordUserDevice("u1", buildDeviceSignals({ deviceId: "d", hardware: "hw", ip: "1.1.1.1" }));
    expect(userDevice.upsert).toHaveBeenCalledTimes(2);
    expect(userDevice.upsert.mock.calls.map((c) => c[0].create.kind)).toEqual(["id", "hw"]);
  });
});
