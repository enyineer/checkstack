import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { z } from "zod";
import { TcpHealthCheckStrategy } from "../plugins/healthcheck-tcp-backend/src/strategy";
import { SshHealthCheckStrategy } from "../plugins/healthcheck-ssh-backend/src/strategy";
import { RedisHealthCheckStrategy } from "../plugins/healthcheck-redis-backend/src/strategy";
import { MysqlHealthCheckStrategy } from "../plugins/healthcheck-mysql-backend/src/strategy";
import { PostgresHealthCheckStrategy } from "../plugins/healthcheck-postgres-backend/src/strategy";
import { TlsHealthCheckStrategy } from "../plugins/healthcheck-tls-backend/src/strategy";
import { SnmpHealthCheckStrategy } from "../plugins/healthcheck-snmp-backend/src/strategy";
import { defaultGrpcClient } from "../plugins/healthcheck-grpc-backend/src/strategy";
import { JenkinsHealthCheckStrategy } from "../plugins/healthcheck-jenkins-backend/src/strategy";
import { createRuntimeApi } from "../plugins/healthcheck-container-backend/src/runtime-api";
import { resolveServer } from "../plugins/healthcheck-dns-backend/src/dns-wire";

/**
 * A check reaches private hosts, never the cloud-metadata or link-local ranges.
 * Every transport that connects from inside this process has to refuse them,
 * with the address it actually dials.
 */
const BLOCKED = "169.254.169.254";
const REFUSED = /denied egress range|Refusing to connect/;

const connect = <Config>({
  strategy,
  config,
}: {
  strategy: {
    config: { schema: z.ZodType<Config> };
    createClient(input: { config: Config }): Promise<unknown>;
  };
  config: Record<string, unknown>;
}) => strategy.createClient({ config: strategy.config.schema.parse(config) });

describe("check transports refuse cloud-metadata and link-local targets", () => {
  const base = { host: BLOCKED, timeout: 1000 };
  const database = { database: "d", user: "u", password: "p" };
  const cases: Array<[string, () => Promise<unknown>]> = [
    ["TCP", () => connect({ strategy: new TcpHealthCheckStrategy(), config: { ...base, port: 80 } })],
    ["SSH", () => connect({ strategy: new SshHealthCheckStrategy(), config: { ...base, port: 22, username: "u", password: "p" } })],
    ["Redis", () => connect({ strategy: new RedisHealthCheckStrategy(), config: { ...base, port: 6379 } })],
    ["MySQL", () => connect({ strategy: new MysqlHealthCheckStrategy(), config: { ...base, ...database, port: 3306 } })],
    ["PostgreSQL", () => connect({ strategy: new PostgresHealthCheckStrategy(), config: { ...base, ...database, port: 5432 } })],
    ["TLS", () => connect({ strategy: new TlsHealthCheckStrategy(), config: { ...base, port: 443 } })],
    ["SNMP", () => connect({ strategy: new SnmpHealthCheckStrategy(), config: { ...base } })],
    ["gRPC", () => defaultGrpcClient.check({ host: "fe80::1", port: 50_051, service: "", useTls: false, timeout: 1000 })],
    ["container runtime", () => createRuntimeApi({ endpoint: `http://${BLOCKED}`, container: "c", timeoutMs: 1000 }).ping()],
    ["DNS name server", () => resolveServer({ server: { host: BLOCKED, port: 53 }, timeoutMs: 1000 })],
  ];

  test.each(cases)("%s", async (_name, run) => {
    await expect(run()).rejects.toThrow(REFUSED);
  });

  test("Jenkins", async () => {
    const connected = await new JenkinsHealthCheckStrategy().createClient({
      config: { baseUrl: `http://${BLOCKED}`, username: "u", apiToken: "t", timeout: 1000 },
    });
    const response = await connected.client.exec({ path: "/api/json" });
    expect(response.error).toMatch(REFUSED);
  });
});

/**
 * The static half: a check plugin file that opens a connection has to use a
 * guarded helper, or be listed here with where its address was checked.
 */
const OPENS_CONNECTION =
  /(?<![.\w])fetch\(|Bun\.connect\(|\b(?:net|tls)\.connect\(|\b(?:net|tls)\.createConnection\(|mysql\.createConnection\(|new net\.Socket\(|dgram\.createSocket\(|new (?:Client|Redis|ImapFlow|WebSocket)\(|new grpc\.Client\(|mqtt\.connect\(|snmp\.create\w*Session\(|createTransport\(/;

const GUARD =
  /\b(?:withGuardedAddress|resolveGuardedTarget|connectGuardedTcp|connectGuardedTls|createGuardedFetch|resolveAndValidateAddresses|resolveAndValidateHost)\(/;

/** Files that dial an address another file has checked, and that file. */
const CHECKED_BY: Record<string, string> = {
  "plugins/healthcheck-dns-backend/src/dns-wire.ts": "plugins/healthcheck-dns-backend/src/dns-wire.ts",
  "plugins/healthcheck-http-backend/src/connect-probe.ts": "plugins/healthcheck-http-backend/src/strategy.ts",
  "plugins/healthcheck-imap-backend/src/imap-session.ts": "plugins/healthcheck-imap-backend/src/strategy.ts",
  "plugins/healthcheck-ldap-backend/src/ldap-session.ts": "plugins/healthcheck-ldap-backend/src/strategy.ts",
  "plugins/healthcheck-mail-roundtrip-backend/src/roundtrip.ts": "plugins/healthcheck-mail-roundtrip-backend/src/strategy.ts",
  "plugins/healthcheck-mqtt-backend/src/mqtt-session.ts": "plugins/healthcheck-mqtt-backend/src/strategy.ts",
  "plugins/healthcheck-websocket-backend/src/ws-session.ts": "plugins/healthcheck-websocket-backend/src/strategy.ts",
};

/** Files whose connections never leave the machine or are test fixtures. */
const EXEMPT = new Set([
  "plugins/healthcheck-dns-backend/src/stub-dns-server.ts",
  "plugins/healthcheck-browser-backend/src/testing/test-app.ts",
]);

const root = path.join(import.meta.dir, "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [full]
      : [];
  });
}

const code = (file: string) =>
  readFileSync(path.join(root, file), "utf8")
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .replaceAll(/^\s*\/\/.*$/gm, "");

describe("check plugins open connections through the egress guard", () => {
  const files = readdirSync(path.join(root, "plugins"))
    .filter((name) => /^(?:healthcheck|collector)-.+-backend$/.test(name))
    .flatMap((name) => sourceFiles(path.join(root, "plugins", name, "src")))
    .map((file) => path.relative(root, file));

  test("the scan finds the check plugins", () => {
    expect(files.filter((file) => OPENS_CONNECTION.test(code(file))).length).toBeGreaterThan(10);
  });

  test("every connecting file is guarded", () => {
    const unguarded = files.filter((file) => {
      if (EXEMPT.has(file) || !OPENS_CONNECTION.test(code(file))) return false;
      return !GUARD.test(code(CHECKED_BY[file] ?? file));
    });
    expect(unguarded).toEqual([]);
  });
});

describe("a host name with several addresses", () => {
  test("TCP reaches a server that listens on only one of them", async () => {
    const server = Bun.listen({
      hostname: "127.0.0.1",
      port: 0,
      socket: { data() {} },
    });
    try {
      const connected = await connect({
        strategy: new TcpHealthCheckStrategy(),
        config: { host: "localhost", port: server.port, timeout: 1000 },
      });
      expect(connected).toBeDefined();
    } finally {
      server.stop(true);
    }
  });
});
