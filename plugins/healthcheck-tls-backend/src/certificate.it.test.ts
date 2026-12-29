import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import {
  createServer,
  type SecureVersion,
  type Server,
  type TLSSocket,
} from "node:tls";
import {
  describeItInProcess,
  freePort,
  runProbe,
  selfSignedTls,
} from "@checkstack/test-utils-backend";
import { CertificateCollector } from "./certificate-collector";
import { TlsHealthCheckStrategy } from "./strategy";

// Real TLS handshakes: the REAL strategy (default tls.connect client) and the
// REAL certificate collector against `node:tls` servers with generated certs.
//
// Contract: a handshake that completes is a completed probe (cert facts are
// assertable metrics); a handshake that cannot complete is a transport failure.
// With the default `rejectUnauthorized: true` an untrusted (self-signed) or
// expired cert cannot complete the handshake; with `false` it completes and
// the cert facts are exposed.

const strategy = new TlsHealthCheckStrategy();
const collector = new CertificateCollector();

const DAY_MS = 24 * 60 * 60 * 1000;

interface TlsFixture {
  server: Server;
  port: number;
  cert: ReturnType<typeof selfSignedTls>;
}

async function serve({
  cert,
  maxVersion,
}: {
  cert: ReturnType<typeof selfSignedTls>;
  maxVersion?: SecureVersion;
}): Promise<TlsFixture> {
  const server = createServer({ key: cert.key, cert: cert.cert, maxVersion }, (socket: TLSSocket) => {
    socket.on("error", () => {});
    socket.end();
  });
  server.on("tlsClientError", () => {});
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return { server, port: typeof address === "object" && address ? address.port : 0, cert };
}

function probe({
  port,
  strategyConfig = {},
  rules,
}: {
  port: number;
  strategyConfig?: Record<string, unknown>;
  rules?: unknown;
}) {
  return runProbe({
    strategy,
    strategyConfig: {
      host: "127.0.0.1",
      port,
      servername: "localhost",
      timeout: 5000,
      ...strategyConfig,
    },
    collector,
    collectorConfig: {},
    rules,
  });
}

describeItInProcess("TLS strategy + certificate collector (real handshakes)", () => {
  const fixtures: TlsFixture[] = [];
  let valid: TlsFixture;
  let expired: TlsFixture;
  let tls12Only: TlsFixture;

  beforeAll(async () => {
    valid = await serve({
      cert: selfSignedTls({
        commonName: "localhost",
        hosts: ["localhost", "127.0.0.1"],
        validDays: 90,
      }),
    });
    expired = await serve({
      cert: selfSignedTls({
        commonName: "localhost",
        hosts: ["localhost"],
        notBefore: new Date(Date.now() - 60 * DAY_MS),
        notAfter: new Date(Date.now() - 10 * DAY_MS),
      }),
    });
    tls12Only = await serve({
      cert: selfSignedTls({ commonName: "localhost", hosts: ["localhost"], validDays: 90 }),
      maxVersion: "TLSv1.2",
    });
    fixtures.push(valid, expired, tls12Only);
  });

  afterAll(async () => {
    await Promise.all(
      fixtures.map(
        ({ server }) => new Promise<void>((resolve) => server.close(() => resolve())),
      ),
    );
  });

  it("a certificate the client does not trust (self-signed) cannot complete the handshake: transport failure", async () => {
    const outcome = await probe({ port: valid.port });
    expect(outcome.transportFailure).toMatch(/self.signed|unable to|certificate/i);
    expect(outcome.verdict).toBe("unhealthy");
  });

  it("with rejectUnauthorized=false a self-signed cert is a completed probe exposing cert facts", async () => {
    const outcome = await probe({
      port: valid.port,
      strategyConfig: { rejectUnauthorized: false },
      rules: [
        { field: "valid", operator: "equals", value: true },
        { field: "daysRemaining", operator: "greaterThan", value: 80 },
      ],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.subject).toBe("localhost");
    expect(outcome.result?.issuer).toBe("localhost");
    expect(outcome.result?.daysRemaining).toBeGreaterThanOrEqual(88);
    expect(outcome.result?.daysRemaining).toBeLessThanOrEqual(90);
    expect(new Date(outcome.result?.validTo ?? "").getTime()).toBeGreaterThan(Date.now());
    expect(outcome.verdict).toBe("healthy");
  });

  it("exposes the chain with self-signed flag and the SANs", async () => {
    const outcome = await probe({
      port: valid.port,
      strategyConfig: { rejectUnauthorized: false },
    });
    const chain = JSON.parse(outcome.result?.chain ?? "[]") as Array<{
      subject: string;
      selfSigned: boolean;
      altNames?: string;
      fingerprint?: string;
    }>;
    expect(chain).toHaveLength(1);
    expect(chain[0]?.selfSigned).toBe(true);
    expect(chain[0]?.altNames).toContain("DNS:localhost");
    expect(chain[0]?.fingerprint).toBe(valid.cert.fingerprint256);
  });

  it("an expired cert (handshake accepted) is a completed probe: valid=false, negative daysRemaining, no error", async () => {
    const outcome = await probe({
      port: expired.port,
      strategyConfig: { rejectUnauthorized: false },
      rules: [{ field: "valid", operator: "equals", value: false }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.valid).toBe(false);
    expect(outcome.result?.daysRemaining).toBeLessThanOrEqual(-9);
    expect(outcome.verdict).toBe("healthy");
  });

  it("an expired cert fails a 'valid equals true' assertion, not the collector", async () => {
    const outcome = await probe({
      port: expired.port,
      strategyConfig: { rejectUnauthorized: false },
      rules: [{ field: "valid", operator: "equals", value: true }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.verdict).not.toBe("healthy");
  });

  it("an expired cert with rejectUnauthorized=true cannot complete the handshake: transport failure", async () => {
    const outcome = await probe({ port: expired.port });
    expect(outcome.transportFailure).toBeTruthy();
    expect(outcome.verdict).toBe("unhealthy");
  });

  it("a hostname mismatch (SNI/name not in the cert) completes when rejectUnauthorized=false", async () => {
    const outcome = await probe({
      port: valid.port,
      strategyConfig: { rejectUnauthorized: false, servername: "other.example" },
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.subject).toBe("localhost");
  });

  it("a hostname mismatch is a transport failure when rejectUnauthorized=true", async () => {
    const outcome = await probe({
      port: valid.port,
      strategyConfig: { servername: "other.example" },
    });
    expect(outcome.transportFailure).toBeTruthy();
  });

  it("exposes the negotiated protocol, version and cipher; a minimum-version rule passes on TLS 1.3", async () => {
    const outcome = await probe({
      port: valid.port,
      strategyConfig: { rejectUnauthorized: false },
      rules: [{ field: "protocolVersion", operator: "greaterThanOrEqual", value: 1.2 }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.protocol).toBe("TLSv1.3");
    expect(outcome.result?.protocolVersion).toBe(1.3);
    expect(outcome.result?.cipher).toMatch(/^TLS_/);
    expect(outcome.verdict).toBe("healthy");
  });

  it("a server that only speaks TLS 1.2 completes the probe; a TLS 1.3 minimum fails the ASSERTION, not the collector", async () => {
    const outcome = await probe({
      port: tls12Only.port,
      strategyConfig: { rejectUnauthorized: false },
      rules: [{ field: "protocolVersion", operator: "greaterThanOrEqual", value: 1.3 }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.protocol).toBe("TLSv1.2");
    expect(outcome.result?.protocolVersion).toBe(1.2);
    expect(outcome.verdict).not.toBe("healthy");
  });

  it("hostnameMatch is true for a covered name and false for a mismatch (rejectUnauthorized=false)", async () => {
    const match = await probe({
      port: valid.port,
      strategyConfig: { rejectUnauthorized: false },
      rules: [{ field: "hostnameMatch", operator: "isTrue" }],
    });
    expect(match.result?.hostnameMatch).toBe(true);
    expect(match.verdict).toBe("healthy");

    const mismatch = await probe({
      port: valid.port,
      strategyConfig: { rejectUnauthorized: false, servername: "other.example" },
      rules: [{ field: "hostnameMatch", operator: "isTrue" }],
    });
    expect(mismatch.transportFailure).toBeUndefined();
    expect(mismatch.result?.hostnameMatch).toBe(false);
    expect(mismatch.verdict).not.toBe("healthy");
  });

  it("a host given as an IP address connects without a server name and is matched by its address", async () => {
    const byAddress = { servername: undefined, rejectUnauthorized: false };
    const covered = await probe({ port: valid.port, strategyConfig: byAddress });
    expect(covered.transportFailure).toBeUndefined();
    expect(covered.result?.hostnameMatch).toBe(true);
    const uncovered = await probe({ port: tls12Only.port, strategyConfig: byAddress });
    expect(uncovered.transportFailure).toBeUndefined();
    expect(uncovered.result?.hostnameMatch).toBe(false);
    // Verification stays on: the self-signed certificate is what is refused.
    const strict = await probe({ port: valid.port, strategyConfig: { servername: undefined } });
    expect(strict.transportFailure).toMatch(/self.signed|unable to|certificate/i);
    expect(strict.transportFailure).not.toMatch(/ServerName/i);
  });

  it("a closed port is a transport failure", async () => {
    const outcome = await probe({ port: await freePort() });
    expect(outcome.transportFailure).toBeTruthy();
    expect(outcome.verdict).toBe("unhealthy");
    expect(outcome.result).toBeUndefined();
  });
});
