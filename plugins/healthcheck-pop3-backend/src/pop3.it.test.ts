import { afterEach, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { ImapFlow } from "imapflow";
import { setOutboundTrustProvider } from "@checkstack/backend-api/host";
import { describeItService, freePort, itServices } from "@checkstack/test-utils-backend";
import { MailboxCollector } from "./mailbox-collector";
import { SessionCollector } from "./session-collector";
import { Pop3HealthCheckStrategy } from "./strategy";

const { greenmail, dovecot } = itServices;
const CA_PEM = readFileSync(dovecot.caPath, "utf8");
afterEach(() => setOutboundTrustProvider(undefined));

type Client = Awaited<ReturnType<Pop3HealthCheckStrategy["createClient"]>>["client"];

async function withClient<T>({
  config,
  run,
}: {
  config: Record<string, unknown>;
  run: (client: Client) => Promise<T>;
}): Promise<T> {
  const connected = await new Pop3HealthCheckStrategy().createClient({ config: { timeout: 8000, ...config } });
  try {
    return await run(connected.client);
  } finally {
    await connected.close();
  }
}
const session = ({ client }: { client: Client }) =>
  new SessionCollector().execute({ config: {}, client, pluginId: "healthcheck-pop3" });
const mailbox = ({ client }: { client: Client }) =>
  new MailboxCollector().execute({ config: {}, client, pluginId: "healthcheck-pop3" });

const green = {
  host: greenmail.host,
  port: greenmail.pop3Port,
  security: "none",
  allowInsecureAuth: true,
  username: greenmail.account.user,
  password: greenmail.account.password,
};
const dove = {
  host: dovecot.host,
  port: dovecot.pop3Port,
  security: "starttls",
  username: "pop3-" + Date.now().toString(36),
  password: dovecot.password,
};

describeItService("greenmail", "pop3: plain and implicit TLS (GreenMail)", () => {
  it("signs in and reports the message count (STAT)", async () => {
    const out = await withClient({
      config: green,
      run: async (client) => ({ session: await session({ client }), box: await mailbox({ client }) }),
    });
    expect(out.session.error).toBeUndefined();
    expect(out.session.result.authenticated).toBe(true);
    expect(out.session.result.ready).toBe(true);
    expect(out.box.error).toBeUndefined();
    expect(out.box.result.messages).toBeGreaterThanOrEqual(0);
  });

  it("a wrong password is a metric, not an error", async () => {
    const out = await withClient({ config: { ...green, password: "nope" }, run: (client) => session({ client }) });
    expect(out.error).toBeUndefined();
    expect(out.result.authAttempted).toBe(true);
    expect(out.result.authenticated).toBe(false);
    expect(out.result.authResponse).toBeTruthy();
  });

  it("withholds credentials on an unencrypted connection unless allowed", async () => {
    const out = await withClient({ config: { ...green, allowInsecureAuth: false }, run: (client) => session({ client }) });
    expect(out.result.authAttempted).toBe(false);
    expect(out.result.authSkippedReason).toContain("not encrypted");
  });

  it("implicit TLS: self-signed certificate reported with verification off, a failure with it on", async () => {
    const config = { ...green, port: greenmail.pop3sPort, security: "tls", allowInsecureAuth: false };
    const out = await withClient({ config: { ...config, verifyCertificate: false }, run: (client) => session({ client }) });
    expect(out.error).toBeUndefined();
    expect(out.result.tlsEstablished).toBe(true);
    expect(out.result.certValid).toBe(false);
    expect(out.result.authenticated).toBe(true);
    await expect(new Pop3HealthCheckStrategy().createClient({ config: { ...config, timeout: 5000 } })).rejects.toThrow();
  });

  it("a mail delivered to the mailbox shows up in the count", async () => {
    const before = await withClient({ config: green, run: (client) => mailbox({ client }) });
    const sender = new ImapFlow({ host: greenmail.host, port: greenmail.imapPort, secure: false, doSTARTTLS: false, logger: false, auth: { user: greenmail.account.user, pass: greenmail.account.password } });
    sender.on("error", () => {});
    await sender.connect();
    await sender.append("INBOX", "From: a@it.test\r\nTo: b@it.test\r\nSubject: pop3 count\r\n\r\nx\r\n");
    await sender.logout();
    const after = await withClient({ config: green, run: (client) => mailbox({ client }) });
    expect((after.result.messages ?? 0)).toBe((before.result.messages ?? 0) + 1);
  });

  it("STLS required but not offered: metric, no credentials sent", async () => {
    const out = await withClient({ config: { ...green, security: "starttls", allowInsecureAuth: false }, run: (client) => session({ client }) });
    expect(out.error).toBeUndefined();
    expect(out.result.supportsStls).toBe(false);
    expect(out.result.authAttempted).toBe(false);
    expect(out.result.ready).toBe(false);
  });

  it("a closed port rejects quickly", async () => {
    const port = await freePort();
    await expect(
      new Pop3HealthCheckStrategy().createClient({ config: { host: "127.0.0.1", port, security: "none", timeout: 2000 } }),
    ).rejects.toThrow();
  });
});

describeItService("dovecot", "pop3: STLS (Dovecot)", () => {
  it("upgrades with STLS, verifies the certificate, signs in and reads STAT", async () => {
    setOutboundTrustProvider(async () => [CA_PEM]);
    const out = await withClient({
      config: dove,
      run: async (client) => ({ session: await session({ client }), box: await mailbox({ client }) }),
    });
    expect(out.session.error).toBeUndefined();
    expect(out.session.result.supportsStls).toBe(true);
    expect(out.session.result.tlsEstablished).toBe(true);
    expect(out.session.result.certValid).toBe(true);
    expect(out.session.result.authenticated).toBe(true);
    // A fresh mailbox is empty: zero messages is a completed command.
    expect(out.box.error).toBeUndefined();
    expect(out.box.result.messages).toBe(0);
  });

  it("an untrusted CA with verification on fails the handshake", async () => {
    setOutboundTrustProvider(async () => []);
    await expect(new Pop3HealthCheckStrategy().createClient({ config: { ...dove, timeout: 5000 } })).rejects.toThrow();
  });

  it("the implicit-TLS port works and a wrong password is a metric", async () => {
    setOutboundTrustProvider(async () => [CA_PEM]);
    const bad = await withClient({
      config: { ...dove, port: dovecot.pop3sPort, security: "tls", password: "wrong" },
      run: (client) => session({ client }),
    });
    expect(bad.error).toBeUndefined();
    expect(bad.result.authenticated).toBe(false);
  });
});
