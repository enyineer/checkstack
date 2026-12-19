import { afterEach, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { setOutboundTrustProvider } from "@checkstack/backend-api/host";
import { evaluateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
import { describeItService, freePort, itServices } from "@checkstack/test-utils-backend";
import { AuthCollector } from "./auth-collector";
import { RecipientCollector } from "./recipient-collector";
import { SessionCollector } from "./session-collector";
import { SmtpHealthCheckStrategy } from "./strategy";

// Real servers, driven through the REAL strategy and collectors:
//  - GreenMail: plain SMTP (AUTH PLAIN/LOGIN) and implicit-TLS SMTPS (self-signed cert)
//  - Mailpit (`mailpit-tls`): STARTTLS with the test-only CA-signed certificate
//  - Mailpit (`mailpit`): no TLS offered at all
//
// Contract (healthcheck-collectors.md): a refused login (535), a banner code,
// a server that does not offer STARTTLS and an untrusted-but-accepted
// certificate are COMPLETED conversations and land in the result. A refused
// connection, a timeout and an untrusted certificate with verification ON are
// transport failures and reject createClient.

const { greenmail, mailpit } = itServices;
const CA_PEM = readFileSync(
  new URL("../../../test-fixtures/it/mailpit/it_test_only_ca.crt", import.meta.url),
  "utf8",
);

afterEach(() => setOutboundTrustProvider(undefined));

async function withClient<T>({
  config,
  run,
}: {
  config: Record<string, unknown>;
  run: (client: Awaited<ReturnType<SmtpHealthCheckStrategy["createClient"]>>["client"]) => Promise<T>;
}): Promise<T> {
  const connected = await new SmtpHealthCheckStrategy().createClient({
    config: { timeout: 8000, ...config },
  });
  try {
    return await run(connected.client);
  } finally {
    await connected.close();
  }
}

const session = ({ client }: { client: Parameters<SessionCollector["execute"]>[0]["client"] }) =>
  new SessionCollector().execute({ config: {}, client, pluginId: "healthcheck-smtp" });

function verdict({
  rules,
  result,
}: {
  rules: Array<{ field: string; operator: string; value?: string | number | boolean }>;
  result: Record<string, unknown>;
}) {
  return evaluateAssertionSet({ set: normalizeAssertionSet(rules), result }).verdict;
}

describeItService("greenmail", "smtp: plain and implicit TLS (GreenMail)", () => {
  const plain = { host: greenmail.host, port: greenmail.smtpPort, security: "none" };

  it("reports the banner, capabilities and AUTH mechanisms of a plain session", async () => {
    const out = await withClient({ config: plain, run: (client) => session({ client }) });
    expect(out.error).toBeUndefined();
    expect(out.result.ready).toBe(true);
    expect(out.result.bannerCode).toBe(220);
    expect(out.result.banner).toContain("GreenMail");
    expect(out.result.authMechanisms).toContain("PLAIN");
    expect(out.result.tlsEstablished).toBe(false);
    expect(out.result.certValid).toBeUndefined();
    expect(verdict({ rules: [{ field: "bannerCode", operator: "equals", value: 220 }], result: out.result })).toBe("healthy");
  });

  it("signs in with the right credentials (AUTH PLAIN) and reports it as a metric", async () => {
    const out = await withClient({
      config: { ...plain, allowInsecureAuth: true, username: greenmail.account.user, password: greenmail.account.password },
      run: (client) => new AuthCollector().execute({ config: {}, client, pluginId: "healthcheck-smtp" }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.attempted).toBe(true);
    expect(out.result.authenticated).toBe(true);
    expect(out.result.authCode).toBe(235);
    expect(out.result.mechanism).toBe("PLAIN");
    expect(out.result.authMs).toBeGreaterThanOrEqual(0);
  });

  it("a rejected login (535) is a metric, not an error", async () => {
    const out = await withClient({
      config: { ...plain, allowInsecureAuth: true, username: greenmail.account.user, password: "wrong-password" },
      run: (client) => new AuthCollector().execute({ config: {}, client, pluginId: "healthcheck-smtp" }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.attempted).toBe(true);
    expect(out.result.authenticated).toBe(false);
    expect(out.result.authCode).toBe(535);
    expect(verdict({ rules: [{ field: "authenticated", operator: "isTrue" }], result: out.result })).not.toBe("healthy");
    expect(verdict({ rules: [{ field: "authCode", operator: "equals", value: 535 }], result: out.result })).toBe("healthy");
  });

  it("never sends credentials over an unencrypted connection unless allowed", async () => {
    const out = await withClient({
      config: { ...plain, username: greenmail.account.user, password: greenmail.account.password },
      run: (client) => new AuthCollector().execute({ config: {}, client, pluginId: "healthcheck-smtp" }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.attempted).toBe(false);
    expect(out.result.authenticated).toBe(false);
    expect(out.result.skippedReason).toContain("not encrypted");
  });

  it("recipient check: an accepted recipient and a transaction that is reset (nothing delivered)", async () => {
    const out = await withClient({
      config: plain,
      run: (client) =>
        new RecipientCollector().execute({
          config: { from: "probe@checkstack.local", to: greenmail.account.address },
          client,
          pluginId: "healthcheck-smtp",
        }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.rcptAccepted).toBe(true);
    expect(out.result.rcptCode).toBe(250);
    expect(out.result.mailFromCode).toBe(250);
  });

  it("implicit TLS with an untrusted certificate reports certValid=false when verification is off", async () => {
    const out = await withClient({
      config: { host: greenmail.host, port: greenmail.smtpsPort, security: "tls", verifyCertificate: false },
      run: (client) => session({ client }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.ready).toBe(true);
    expect(out.result.tlsEstablished).toBe(true);
    expect(out.result.certValid).toBe(false);
    expect(out.result.tlsProtocol).toMatch(/TLS/);
    expect(typeof out.result.certDaysRemaining).toBe("number");
    expect(typeof out.result.certSubject).toBe("string");
  });

  it("implicit TLS with an untrusted certificate and verification ON is a transport failure", async () => {
    await expect(
      new SmtpHealthCheckStrategy().createClient({
        config: { host: greenmail.host, port: greenmail.smtpsPort, security: "tls", timeout: 5000 },
      }),
    ).rejects.toThrow();
  });
});

describeItService("mailpit", "smtp: STARTTLS (Mailpit)", () => {
  const tlsMailpit = { host: mailpit.host, port: mailpit.tls.smtpPort, security: "starttls" };

  it("upgrades with STARTTLS, verifies the certificate against the trusted CA and re-reads the capabilities", async () => {
    setOutboundTrustProvider(async () => [CA_PEM]);
    const out = await withClient({ config: tlsMailpit, run: (client) => session({ client }) });
    expect(out.error).toBeUndefined();
    expect(out.result.ready).toBe(true);
    // The explicit STARTTLS assertions: offered, accepted, upgraded, verified.
    expect(out.result.supportsStarttls).toBe(true);
    expect(out.result.starttlsCode).toBe(220);
    expect(out.result.tlsEstablished).toBe(true);
    expect(out.result.certValid).toBe(true);
    expect(out.result.certSubject).toBe("mailpit.it.test");
    expect(out.result.certDaysRemaining).toBeGreaterThan(365);
    // The post-upgrade EHLO no longer offers STARTTLS.
    expect(out.result.capabilities).not.toContain("STARTTLS");
  });

  it("an untrusted CA with verification ON rejects createClient (handshake cannot complete)", async () => {
    setOutboundTrustProvider(async () => []);
    await expect(
      new SmtpHealthCheckStrategy().createClient({ config: { ...tlsMailpit, timeout: 5000 } }),
    ).rejects.toThrow();
  });

  it("with verification off the same server reports certValid=false and still completes", async () => {
    const out = await withClient({
      config: { ...tlsMailpit, verifyCertificate: false },
      run: (client) => session({ client }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.tlsEstablished).toBe(true);
    expect(out.result.certValid).toBe(false);
  });

  it("AUTH runs after the upgrade without allowInsecureAuth, because the session is encrypted", async () => {
    setOutboundTrustProvider(async () => [CA_PEM]);
    const out = await withClient({
      config: { ...tlsMailpit, username: "anyone", password: "anything" },
      run: (client) => new AuthCollector().execute({ config: {}, client, pluginId: "healthcheck-smtp" }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.attempted).toBe(true);
    expect(out.result.authenticated).toBe(true);
  });

  it("a server that never offers STARTTLS is a metric (supportsStarttls=false), not an error", async () => {
    const out = await withClient({
      config: { host: mailpit.host, port: mailpit.smtpPort, security: "starttls" },
      run: (client) => session({ client }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.ready).toBe(true);
    expect(out.result.supportsStarttls).toBe(false);
    expect(out.result.tlsEstablished).toBe(false);
  });
});

describeItService("greenmail", "smtp: transport failures", () => {
  it("a closed port rejects createClient quickly", async () => {
    const closedPort = await freePort();
    const started = Date.now();
    await expect(
      new SmtpHealthCheckStrategy().createClient({
        config: { host: "127.0.0.1", port: closedPort, security: "none", timeout: 2000 },
      }),
    ).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
