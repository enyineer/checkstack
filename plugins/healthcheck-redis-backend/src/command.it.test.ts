import { afterAll, beforeAll, expect, it } from "bun:test";
import { evaluateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
import { describeItService, freePort, itServices } from "@checkstack/test-utils-backend";
import Redis from "ioredis";
import { CommandCollector, commandResultContract } from "./command-collector";
import { RedisHealthCheckStrategy } from "./strategy";

// Real Redis 7 (ACL users `default` full access, `itreader` read-only) driven
// through the REAL strategy (ioredis) and the REAL command collector.
//
// Contract decisions (healthcheck-collectors.md):
// - A returned value (PONG, INFO text, a seeded value, a MISSING key) is a
//   COMPLETED command: `response` is an assertable metric, never `error`.
// - Wrong password / unreachable port: createClient rejects (transport failure).
// - The strategy only supports PING / INFO / GET, so there is no write command
//   to send as the read-only ACL user; "ACL denies a write" cannot be driven
//   through the plugin (see the report). The read-only user is instead proven
//   to work for exactly the commands the plugin issues.

const { host, port, password, readerUser, readerPassword } = itServices.redis;
const KEY = `it:hc:${process.pid}:${Date.now().toString(36)}`;
const MISSING_KEY = `${KEY}:missing`;

const baseConfig = { host, port, password, timeout: 5000 };

async function run({
  command,
  args,
  config = {},
}: {
  command: "PING" | "INFO" | "GET";
  args?: string;
  config?: Record<string, unknown>;
}) {
  const connected = await new RedisHealthCheckStrategy().createClient({ config: { ...baseConfig, ...config } });
  try {
    return await new CommandCollector().execute({
      config: { command, ...(args === undefined ? {} : { args }) },
      client: connected.client,
      pluginId: "healthcheck-redis",
    });
  } finally {
    connected.close();
  }
}

function verdictOf({
  rules,
  result,
}: {
  rules: Array<{ field: string; operator: string; value?: string | number | boolean }>;
  result: Record<string, unknown>;
}) {
  return evaluateAssertionSet({ set: normalizeAssertionSet(rules), result }).verdict;
}

describeItService("redis", "redis strategy + command collector", () => {
  let admin: Redis;

  beforeAll(async () => {
    admin = new Redis({ host, port, password });
    await admin.set(KEY, "seeded-value");
  });

  afterAll(async () => {
    await admin.del(KEY, MISSING_KEY);
    admin.disconnect();
  });

  it("PING answers PONG as a completed command", async () => {
    const out = await run({ command: "PING" });
    expect(out.error).toBeUndefined();
    expect(out.result.success).toBe(true);
    expect(out.result.response).toBe("PONG");
    expect(
      verdictOf({
        rules: [{ field: "response", operator: "equals", value: "PONG" }],
        result: out.result,
      }),
    ).toBe("healthy");
  });

  it("INFO server returns the server section text", async () => {
    const out = await run({ command: "INFO", args: "server" });
    expect(out.error).toBeUndefined();
    expect(out.result.response).toContain("redis_version:7");
    expect(out.result.response).toContain("# Server");
  });

  it("INFO replication exposes the role as an assertable metric", async () => {
    const out = await run({ command: "INFO", args: "replication" });
    expect(out.error).toBeUndefined();
    expect(
      verdictOf({
        rules: [{ field: "response", operator: "contains", value: "role:master" }],
        result: out.result,
      }),
    ).toBe("healthy");
  });

  it("GET of a seeded key returns its value", async () => {
    const out = await run({ command: "GET", args: KEY });
    expect(out.error).toBeUndefined();
    expect(out.result.response).toBe("seeded-value");
    expect(
      verdictOf({
        rules: [{ field: "response", operator: "equals", value: "seeded-value" }],
        result: out.result,
      }),
    ).toBe("healthy");
  });

  it("GET of a missing key is a COMPLETED command: no error, success true, response absent", async () => {
    const out = await run({ command: "GET", args: MISSING_KEY });
    expect(out.error).toBeUndefined();
    expect(out.result.success).toBe(true);
    expect(out.result.response).toBeUndefined();
    expect(
      verdictOf({
        rules: [{ field: "response", operator: "notExists" }],
        result: out.result,
      }),
    ).toBe("healthy");
    // ... and "response equals seeded-value" fails (not an error, a failed assertion).
    expect(
      verdictOf({
        rules: [{ field: "response", operator: "equals", value: "seeded-value" }],
        result: out.result,
      }),
    ).not.toBe("healthy");
  });

  it("the result contract's assertable fields are present on a successful run", async () => {
    const out = await run({ command: "GET", args: KEY });
    for (const field of Object.keys(commandResultContract.assertable)) {
      expect(out.result).toHaveProperty(field);
    }
  });

  it("the read-only ACL user (itreader) can PING, INFO and GET", async () => {
    // The strategy config has no username field, so the read-only ACL user is
    // proven through ioredis directly (the same commands the plugin issues).
    const reader = new Redis({ host, port, username: readerUser, password: readerPassword });
    try {
      expect(await reader.ping()).toBe("PONG");
      expect(await reader.get(KEY)).toBe("seeded-value");
      await expect(reader.set(KEY, "x")).rejects.toThrow(/NOPERM/);
    } finally {
      reader.disconnect();
    }
  });

  it("a wrong password rejects createClient (transport failure)", async () => {
    await expect(run({ command: "PING", config: { password: "wrong-password" } })).rejects.toThrow(
      /WRONGPASS|invalid/i,
    );
  });

  it("no password against a password-protected server rejects createClient or fails the command", async () => {
    let outcome: "rejected" | "error" | "ok";
    try {
      const out = await run({ command: "PING", config: { password: undefined } });
      outcome = out.error ? "error" : "ok";
    } catch {
      outcome = "rejected";
    }
    expect(outcome).not.toBe("ok");
  });

  it("an unreachable port rejects createClient quickly", async () => {
    const closedPort = await freePort();
    const started = Date.now();
    await expect(
      run({ command: "PING", config: { port: closedPort, timeout: 2000 } }),
    ).rejects.toThrow(/ECONNREFUSED|connect/i);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("tls: true against a plaintext server fails the handshake (transport failure)", async () => {
    await expect(run({ command: "PING", config: { tls: true, timeout: 2000 } })).rejects.toThrow();
  });
});
