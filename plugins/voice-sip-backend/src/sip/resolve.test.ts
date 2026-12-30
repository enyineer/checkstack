import { describe, expect, it } from "bun:test";
import {
  orderSrv,
  resolveSipCandidates,
  type SipDns,
  type SrvAnswer,
} from "./resolve";

const srv = (
  name: string,
  priority: number,
  weight = 0,
  port = 5060,
): SrvAnswer => ({ name, priority, weight, port });

function dns({
  records = {},
  addresses = {},
}: {
  records?: Record<string, SrvAnswer[]>;
  addresses?: Record<string, string[]>;
}): SipDns & { asked: string[] } {
  const asked: string[] = [];
  const missing = () =>
    Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
  return {
    asked,
    resolveSrv: async (name) => {
      asked.push(name);
      const found = records[name];
      if (!found) throw missing();
      return found;
    },
    lookup: async (host) => {
      const found = addresses[host];
      if (!found) throw missing();
      return found.map((address) => ({
        address,
        family: address.includes(":") ? 6 : 4,
      }));
    },
  };
}

const resolve = (
  source: SipDns,
  overrides: Partial<Parameters<typeof resolveSipCandidates>[0]> = {},
) =>
  resolveSipCandidates({
    host: "sip.example.com",
    port: 5060,
    transport: "udp",
    dns: source,
    ...overrides,
  });

describe("orderSrv", () => {
  it("orders by priority", () => {
    expect(
      orderSrv({ records: [srv("b", 20), srv("a", 10)] }).map((r) => r.name),
    ).toEqual(["a", "b"]);
  });

  it("picks by weight within a priority", () => {
    const records = [srv("light", 10, 10), srv("heavy", 10, 90)];
    const first = (value: number) =>
      orderSrv({ records, random: () => value })[0].name;
    expect(first(0.05)).toBe("light");
    expect(first(0.5)).toBe("heavy");
    expect(first(0.99)).toBe("heavy");
  });

  it("keeps every record, weight 0 included", () => {
    const records = [srv("a", 1, 0), srv("b", 1, 0), srv("c", 1, 5)];
    expect(orderSrv({ records, random: () => 0.9 })).toHaveLength(3);
  });
});

describe("resolveSipCandidates", () => {
  it("uses an IP literal as it is, without DNS", async () => {
    const source = dns({});
    expect(await resolve(source, { host: "203.0.113.7" })).toEqual([
      { address: "203.0.113.7", family: 4, port: 5060 },
    ]);
    expect(await resolve(source, { host: "2001:db8::1", port: 5070 })).toEqual([
      { address: "2001:db8::1", family: 6, port: 5070 },
    ]);
    expect(source.asked).toEqual([]);
  });

  it("follows the SRV records in priority order, with their ports, not the A record", async () => {
    const source = dns({
      records: {
        "_sip._udp.sip.example.com": [
          srv("two.example.com", 20, 0, 5062),
          srv("one.example.com", 10, 0, 5061),
        ],
      },
      addresses: {
        "sip.example.com": ["192.0.2.99"],
        "one.example.com": ["192.0.2.1"],
        "two.example.com": ["192.0.2.2", "2001:db8::2"],
      },
    });
    expect(await resolve(source)).toEqual([
      { address: "192.0.2.1", family: 4, port: 5061 },
      { address: "192.0.2.2", family: 4, port: 5062 },
      { address: "2001:db8::2", family: 6, port: 5062 },
    ]);
  });

  it("asks for the configured transport", async () => {
    const source = dns({ addresses: { "sip.example.com": ["192.0.2.1"] } });
    await resolve(source, { transport: "tcp" });
    expect(source.asked).toEqual(["_sip._tcp.sip.example.com"]);
  });

  it("skips SRV when the user set another port", async () => {
    const source = dns({
      records: { "_sip._udp.sip.example.com": [srv("one.example.com", 1)] },
      addresses: { "sip.example.com": ["192.0.2.9"] },
    });
    expect(await resolve(source, { port: 5080 })).toEqual([
      { address: "192.0.2.9", family: 4, port: 5080 },
    ]);
    expect(source.asked).toEqual([]);
  });

  it("falls back to the addresses of the host without SRV records, or when the lookup fails", async () => {
    const expected = [{ address: "192.0.2.9", family: 4 as const, port: 5060 }];
    const addresses = { "sip.example.com": ["192.0.2.9"] };
    expect(await resolve(dns({ addresses }))).toEqual(expected);
    expect(
      await resolve(
        dns({ records: { "_sip._udp.sip.example.com": [] }, addresses }),
      ),
    ).toEqual(expected);
  });

  it('says that the service is not offered for an SRV target of "."', async () => {
    for (const root of [".", ""]) {
      await expect(
        resolve(
          dns({
            records: { "_sip._udp.sip.example.com": [srv(root, 0, 0, 0)] },
            addresses: { "sip.example.com": ["192.0.2.9"] },
          }),
        ),
      ).rejects.toThrow("does not offer SIP over UDP");
    }
  });

  it("skips a target without an address", async () => {
    const source = dns({
      records: {
        "_sip._udp.sip.example.com": [
          srv("gone.example.com", 1),
          srv("here.example.com", 2),
        ],
      },
      addresses: { "here.example.com": ["192.0.2.3"] },
    });
    expect((await resolve(source)).map((c) => c.address)).toEqual([
      "192.0.2.3",
    ]);
  });

  it("explains a name without an address in plain words, without error codes", async () => {
    const error = await resolve(dns({})).catch((caught: Error) => caught);
    const message = (error as Error).message;
    expect(message).toContain("There is no address for sip.example.com.");
    expect(message).toContain("forward that name");
    expect(message).toContain("as Provider domain");
    expect(message).not.toContain("ENOTFOUND");
  });

  it("does not connect to link-local or cloud metadata addresses that DNS returns", async () => {
    const source = dns({
      records: { "_sip._udp.sip.example.com": [srv("evil.example.com", 1)] },
      addresses: { "evil.example.com": ["169.254.169.254", "fe80::1"] },
    });
    await expect(resolve(source)).rejects.toThrow("cloud metadata");
    const mixed = dns({
      addresses: { "sip.example.com": ["169.254.169.254", "10.0.0.5"] },
    });
    expect((await resolve(mixed)).map((c) => c.address)).toEqual(["10.0.0.5"]);
  });
});

describe("an address the user typed", () => {
  const resolve = (host: string) =>
    resolveSipCandidates({ host, port: 5060, transport: "udp" });

  it.each(["169.254.169.254", "169.254.0.10", "fe80::1", "::ffff:169.254.169.254"])(
    "refuses the link-local or metadata address %s",
    async (host) => {
      await expect(resolve(host)).rejects.toThrow("link-local or cloud metadata");
    },
  );

  it.each(["192.168.1.10", "10.0.0.5", "127.0.0.1", "fd00::5"])(
    "allows the private address %s",
    async (host) => {
      expect(await resolve(host)).toMatchObject([{ address: host }]);
    },
  );
});
