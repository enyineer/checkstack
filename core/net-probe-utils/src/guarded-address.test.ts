import { describe, expect, test } from "bun:test";
import { tlsServerName, withGuardedAddress } from "./guarded-socket";

const lookupOf = (addresses: string[]) => {
  let calls = 0;
  return {
    calls: () => calls,
    lookupFn: async () => {
      calls++;
      return addresses.map((address) => ({
        address,
        family: address.includes(":") ? 6 : 4,
      }));
    },
  };
};

const refused = () =>
  Object.assign(new Error("connect refused"), { code: "ECONNREFUSED" });

describe("withGuardedAddress", () => {
  test("resolves once and hands the driver the checked address", async () => {
    const dns = lookupOf(["10.0.0.5"]);
    const ip = await withGuardedAddress({
      host: "db.internal",
      policy: { lookupFn: dns.lookupFn },
      attempt: async (address) => address.ip,
    });
    expect(ip).toBe("10.0.0.5");
    expect(dns.calls()).toBe(1);
  });

  test("tries the next address of the host when one refuses", async () => {
    const tried: string[] = [];
    const ip = await withGuardedAddress({
      host: "db.internal",
      policy: { lookupFn: lookupOf(["::1", "127.0.0.1"]).lookupFn },
      attempt: async (address) => {
        tried.push(address.ip);
        if (address.family === 6) throw refused();
        return address.ip;
      },
    });
    expect(ip).toBe("127.0.0.1");
    expect(tried).toEqual(["::1", "127.0.0.1"]);
  });

  test("does not try another address after an answer of the server", async () => {
    const tried: string[] = [];
    await expect(
      withGuardedAddress({
        host: "db.internal",
        policy: { lookupFn: lookupOf(["10.0.0.5", "10.0.0.6"]).lookupFn },
        attempt: async ({ ip }) => {
          tried.push(ip);
          throw new Error("password authentication failed");
        },
      }),
    ).rejects.toThrow("password authentication failed");
    expect(tried).toEqual(["10.0.0.5"]);
  });

  test("refuses a name with any blocked address without connecting", async () => {
    let attempts = 0;
    await expect(
      withGuardedAddress({
        host: "rebind.example",
        policy: { lookupFn: lookupOf(["10.0.0.5", "169.254.169.254"]).lookupFn },
        attempt: async () => ++attempts,
      }),
    ).rejects.toThrow(/denied egress range/);
    expect(attempts).toBe(0);
  });

  test("verifies TLS against the name, not an address", () => {
    expect(tlsServerName("db.internal")).toBe("db.internal");
    expect(tlsServerName("10.0.0.5")).toBeUndefined();
    expect(tlsServerName("[::1]")).toBeUndefined();
  });
});
