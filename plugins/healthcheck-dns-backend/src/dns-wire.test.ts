import { describe, expect, it } from "bun:test";
import * as dgram from "node:dgram";
import path from "node:path";
import { formatServerAddress, parseServerAddress, preferIpv4, queryDns, resolveServer } from "./dns-wire";
import { DnsHealthCheckStrategy } from "./strategy";
import { LookupCollector } from "./lookup-collector";
import { startStubDnsServer } from "./stub-dns-server";

const query = { name: "www.test", type: "A", recursionDesired: false, dnssec: false } as const;

describe("resolveServer", () => {
  it("keeps an address and looks a name up", async () => {
    const lookupHost = async () => ({ address: "10.0.0.7" });
    expect(await resolveServer({ server: { host: "::1", port: 53 }, timeoutMs: 50, lookupHost })).toEqual({
      host: "::1",
      port: 53,
    });
    expect(await resolveServer({ server: { host: "ns.test", port: 5353 }, timeoutMs: 50, lookupHost })).toEqual({
      host: "10.0.0.7",
      port: 5353,
    });
  });

  it("gives up on a lookup that does not answer, and survives its late failure", async () => {
    const slow = () =>
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("late")), 60));
    await expect(
      resolveServer({ server: { host: "ns.test", port: 53 }, timeoutMs: 20, lookupHost: slow }),
    ).rejects.toThrow(/name server ns\.test: the lookup timed out/);
    await Bun.sleep(80);
  });

  it("an unknown name server is an error, not an answer without records", async () => {
    const notFound = async () => {
      throw Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" });
    };
    const error = await resolveServer({
      server: { host: "ns.test", port: 53 },
      timeoutMs: 50,
      lookupHost: notFound,
    }).catch((error_: unknown) => error_);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toHaveProperty("code");
  });
});

describe("preferIpv4", () => {
  it("takes an IPv4 address whatever the order, else the first one", () => {
    const v6 = { address: "::1" };
    const v4 = { address: "127.0.0.1" };
    expect(preferIpv4([v6, v4])).toBe(v4);
    expect(preferIpv4([v4, v6])).toBe(v4);
    expect(preferIpv4([v6])).toBe(v6);
    expect(preferIpv4([])).toBeUndefined();
  });
});

describe("formatServerAddress", () => {
  it("round-trips with parseServerAddress", () => {
    for (const value of ["8.8.8.8", "8.8.8.8:5353", "::1", "[::1]:5353"]) {
      expect(formatServerAddress({ server: parseServerAddress({ value }) })).toBe(value);
    }
  });
});

describe("queryDns", () => {
  it("rejects on a timeout, a malformed answer and an unusable port, and leaves nothing behind", async () => {
    const silent = dgram.createSocket("udp4");
    const garbage = dgram.createSocket("udp4");
    garbage.on("message", (_message, remote) => {
      // Two datagrams: the second arrives after the exchange ended.
      garbage.send(Buffer.from([1, 2, 3]), remote.port, remote.address);
      garbage.send(Buffer.from([1, 2, 3]), remote.port, remote.address);
    });
    await new Promise<void>((resolve) => silent.bind(0, "127.0.0.1", resolve));
    await new Promise<void>((resolve) => garbage.bind(0, "127.0.0.1", resolve));
    try {
      const ask = (port: number) =>
        queryDns({ ...query, server: { host: "127.0.0.1", port }, timeoutMs: 100 });
      await expect(ask(silent.address().port)).rejects.toThrow(/timed out/);
      await expect(ask(garbage.address().port)).rejects.toThrow();
      await expect(ask(99_999)).rejects.toThrow();
      await Bun.sleep(150);
    } finally {
      silent.close();
      garbage.close();
    }
  });

  it("a name server lookup that fails after the timeout does not end the process", async () => {
    // In a child process: an uncaught error in a callback cannot be asserted here.
    const script = `
      const dns = require("node:dns");
      const fail = () => Object.assign(new Error("getaddrinfo EAI_AGAIN"), { code: "EAI_AGAIN" });
      dns.lookup = (host, options, callback) => {
        setTimeout(() => (callback ?? options)(fail()), 300);
      };
      dns.promises.lookup = () => new Promise((_, reject) => setTimeout(() => reject(fail()), 300));
      const { queryDns } = await import(${JSON.stringify(path.join(import.meta.dir, "dns-wire.ts"))});
      const outcome = await queryDns({
        server: { host: "ns1.example.test", port: 53 }, name: "a.test", type: "A",
        recursionDesired: false, dnssec: false, timeoutMs: 100,
      }).then(() => "answered", (error) => error.message);
      await Bun.sleep(500);
      console.log("alive: " + outcome);
    `;
    const child = Bun.spawn({ cmd: [process.execPath, "-e", script], stdout: "pipe", stderr: "pipe" });
    const [out, err] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    expect(err).toBe("");
    expect(out).toContain("alive: Could not find the address of name server ns1.example.test");
  });
});

describe("the lookup item's name server", () => {
  it("is the server that is asked, by address or by name, also for the DNSSEC flag", async () => {
    const connection = await startStubDnsServer({ authenticatedData: false, answers: { "www.test": ["10.0.0.1"] } });
    const item = await startStubDnsServer({ authenticatedData: true, answers: { "www.test": ["10.0.0.2"] } });
    const { client } = await new DnsHealthCheckStrategy().createClient({
      config: { nameserver: `127.0.0.1:${connection.port}`, timeout: 2000 },
    });
    const run = (nameserver?: string) =>
      new LookupCollector().execute({
        config: {
          hostname: "www.test",
          recordType: "A",
          checkDnssec: true,
          ...(nameserver === undefined ? {} : { nameserver }),
        },
        client,
        pluginId: "healthcheck-dns",
      });
    try {
      expect((await run()).result).toMatchObject({ values: ["10.0.0.1"], dnssecValidated: false });
      expect((await run("  ")).result.values).toEqual(["10.0.0.1"]);
      for (const nameserver of [`127.0.0.1:${item.port}`, ` localhost:${item.port} `]) {
        const out = await run(nameserver);
        expect(out.error).toBeUndefined();
        expect(out.result).toMatchObject({ values: ["10.0.0.2"], dnssecValidated: true });
      }
    } finally {
      await connection.close();
      await item.close();
    }
  });

  it("a name server that is down fails the lookup", async () => {
    const { client } = await new DnsHealthCheckStrategy().createClient({ config: { timeout: 500 } });
    const out = await client.exec({ hostname: "localhost", recordType: "A", nameserver: "127.0.0.1:9" });
    expect(out.error).toBeDefined();
  });
});
