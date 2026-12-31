import { setOutboundTrustProvider } from "@checkstack/backend-api/host";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { HttpHealthCheckStrategy } from "./strategy";

/**
 * A real HTTPS server whose certificate is signed by a private CA that is NOT in
 * the system roots. The check fails until the CA is provided through the trust
 * provider (what Settings > Outbound network > Trusted certificates installs);
 * no restart in between.
 */
describe("HTTP check: Trust Checkstack's certificates", () => {
  let dir = "";
  let caPem = "";
  let server: ReturnType<typeof Bun.serve>;
  const loopback = async () => [{ address: "127.0.0.1", family: 4 }];
  const strategy = new HttpHealthCheckStrategy(loopback);

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "http-trust-"));
    const run = (args: string[]) =>
      execFileSync("openssl", args, { cwd: dir, stdio: "pipe" });
    run([
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      "ca.key",
      "-out",
      "ca.pem",
      "-days",
      "2",
      "-subj",
      "/CN=Test Corporate CA",
      "-addext",
      "basicConstraints=critical,CA:TRUE",
    ]);
    run([
      "req",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      "server.key",
      "-out",
      "server.csr",
      "-subj",
      "/CN=localhost",
    ]);
    writeFileSync(
      path.join(dir, "ext.cnf"),
      "subjectAltName=DNS:localhost,IP:127.0.0.1\nbasicConstraints=CA:FALSE\n",
    );
    run([
      "x509",
      "-req",
      "-in",
      "server.csr",
      "-CA",
      "ca.pem",
      "-CAkey",
      "ca.key",
      "-CAcreateserial",
      "-out",
      "server.pem",
      "-days",
      "2",
      "-extfile",
      "ext.cnf",
    ]);
    caPem = readFileSync(path.join(dir, "ca.pem"), "utf8");
    server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      tls: {
        cert: readFileSync(path.join(dir, "server.pem"), "utf8"),
        key: readFileSync(path.join(dir, "server.key"), "utf8"),
      },
      fetch: () => new Response("ok"),
    });
  });

  afterAll(() => {
    void server.stop(true);
    rmSync(dir, { recursive: true, force: true });
  });

  afterEach(() => setOutboundTrustProvider(undefined));

  const exec = async ({ trust }: { trust: boolean | undefined }) => {
    const connected = await strategy.createClient({
      config: {
        timeout: 5000,
        authType: "none",
        ...(trust === undefined ? {} : { trustCheckstackCertificates: trust }),
      } as Parameters<typeof strategy.createClient>[0]["config"],
    });
    return connected.client.exec({
      url: `https://localhost:${server.port}/`,
      method: "GET",
      timeout: 5000,
    });
  };

  it("fails without the CA, then succeeds once the provider supplies it (no restart)", async () => {
    await expect(exec({ trust: true })).rejects.toBeDefined();

    setOutboundTrustProvider(async () => [caPem]);
    const result = await exec({ trust: true });
    expect(result.statusCode).toBe(200);
    expect(result.body).toBe("ok");

    // The certificate is removed again: trust goes away on the next run.
    setOutboundTrustProvider(async () => []);
    await expect(exec({ trust: true })).rejects.toBeDefined();
  });

  it("option off: the provided CA is not trusted", async () => {
    setOutboundTrustProvider(async () => [caPem]);
    await expect(exec({ trust: false })).rejects.toBeDefined();
  });

  it("provider failure falls back to system roots (handshake fails, no provider error)", async () => {
    setOutboundTrustProvider(async () => {
      throw new Error("provider down");
    });
    const error = await exec({ trust: true }).catch(
      (caught: unknown) => caught,
    );
    expect(String(error)).not.toContain("provider down");
  });

  it("migrates v3 configs to trust Checkstack's certificates", async () => {
    expect(strategy.config.version).toBe(4);
    const migrated = await strategy.config.migrateRecord({
      version: 3,
      data: { timeout: 5000 },
    });
    expect(migrated.version).toBe(4);
    expect(migrated.data).toMatchObject({ trustCheckstackCertificates: true });
    const kept = await strategy.config.migrateRecord({
      version: 3,
      data: { timeout: 5000, trustCheckstackCertificates: false },
    });
    expect(kept.data).toMatchObject({ trustCheckstackCertificates: false });
  });
});
