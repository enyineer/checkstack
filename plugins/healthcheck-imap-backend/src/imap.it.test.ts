import { afterEach, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { ImapFlow } from "imapflow";
import { setOutboundTrustProvider } from "@checkstack/backend-api/host";
import { describeItService, freePort, itServices } from "@checkstack/test-utils-backend";
import { MailboxCollector } from "./mailbox-collector";
import { SessionCollector } from "./session-collector";
import { ImapHealthCheckStrategy } from "./strategy";

const { greenmail, dovecot } = itServices;
const CA_PEM = readFileSync(dovecot.caPath, "utf8");
afterEach(() => setOutboundTrustProvider(undefined));

type Client = Awaited<ReturnType<ImapHealthCheckStrategy["createClient"]>>["client"];

async function withClient<T>({
  config,
  run,
}: {
  config: Record<string, unknown>;
  run: (client: Client) => Promise<T>;
}): Promise<T> {
  const connected = await new ImapHealthCheckStrategy().createClient({
    config: { timeout: 8000, ...config },
  });
  try {
    return await run(connected.client);
  } finally {
    await connected.close();
  }
}

const session = ({ client }: { client: Client }) =>
  new SessionCollector().execute({ config: {}, client, pluginId: "healthcheck-imap" });
const mailbox = ({ client, config }: { client: Client; config: Record<string, unknown> }) =>
  new MailboxCollector().execute({
    config: { mailbox: "INBOX", unseenOnly: false, ...config },
    client,
    pluginId: "healthcheck-imap",
  });

const green = {
  host: greenmail.host,
  port: greenmail.imapPort,
  security: "none",
  allowInsecureAuth: true,
  username: greenmail.account.user,
  password: greenmail.account.password,
};
const dove = {
  host: dovecot.host,
  port: dovecot.imapPort,
  security: "starttls",
  username: dovecot.user,
  password: dovecot.password,
};

async function append({ opts, subject }: { opts: ConstructorParameters<typeof ImapFlow>[0]; subject: string }) {
  const admin = new ImapFlow({ ...opts, logger: false });
  admin.on("error", () => {});
  await admin.connect();
  try {
    await admin.append("INBOX", `From: it@it.test\r\nTo: x@it.test\r\nSubject: ${subject}\r\n\r\nbody\r\n`);
  } finally {
    await admin.logout();
  }
}

describeItService("greenmail", "imap: plain and implicit TLS (GreenMail)", () => {
  it("signs in and reports greeting and capabilities", async () => {
    const out = await withClient({ config: green, run: (client) => session({ client }) });
    expect(out.error).toBeUndefined();
    expect(out.result.ready).toBe(true);
    expect(out.result.authenticated).toBe(true);
    expect(out.result.capabilities).toContain("IMAP4REV1");
    expect(out.result.tlsEstablished).toBe(false);
  });

  it("a wrong password is a metric, not an error", async () => {
    const out = await withClient({ config: { ...green, password: "nope" }, run: (client) => session({ client }) });
    expect(out.error).toBeUndefined();
    expect(out.result.authAttempted).toBe(true);
    expect(out.result.authenticated).toBe(false);
    expect(out.result.ready).toBe(false);
    expect(out.result.authResponse).toBeTruthy();
  });

  it("does not send credentials unencrypted unless allowed", async () => {
    const out = await withClient({
      config: { ...green, allowInsecureAuth: false },
      run: (client) => session({ client }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.authAttempted).toBe(false);
    expect(out.result.authSkippedReason).toContain("not encrypted");
  });

  it("implicit TLS with an untrusted certificate: reported when verification is off, a failure when on", async () => {
    const config = { ...green, port: greenmail.imapsPort, security: "tls", allowInsecureAuth: false };
    const out = await withClient({ config: { ...config, verifyCertificate: false }, run: (client) => session({ client }) });
    expect(out.error).toBeUndefined();
    expect(out.result.authenticated).toBe(true);
    expect(out.result.tlsEstablished).toBe(true);
    expect(out.result.certValid).toBe(false);
    await expect(
      new ImapHealthCheckStrategy().createClient({ config: { ...config, timeout: 5000 } }),
    ).rejects.toThrow();
  });

  it("counts messages, filters by subject and age, and treats zero matches / a missing mailbox as metrics", async () => {
    const subject = `it-${Date.now().toString(36)}`;
    await append({
      opts: { host: greenmail.host, port: greenmail.imapPort, secure: false, doSTARTTLS: false, auth: { user: greenmail.account.user, pass: greenmail.account.password } },
      subject,
    });
    await withClient({
      config: green,
      run: async (client) => {
        const all = await mailbox({ client, config: {} });
        expect(all.error).toBeUndefined();
        expect(all.result.mailboxExists).toBe(true);
        expect(all.result.messages).toBeGreaterThanOrEqual(1);
        const hit = await mailbox({ client, config: { subject, maxAgeMinutes: 10 } });
        expect(hit.result.matchingCount).toBe(1);
        expect(hit.result.newestMatchAgeSeconds).toBeLessThan(600);
        const none = await mailbox({ client, config: { subject: `${subject}-absent` } });
        expect(none.error).toBeUndefined();
        expect(none.result.matchingCount).toBe(0);
        const missing = await mailbox({ client, config: { mailbox: "No/Such/Box" } });
        expect(missing.error).toBeUndefined();
        expect(missing.result.mailboxExists).toBe(false);
      },
    });
  });

  it("STARTTLS required but not offered: metric, credentials withheld, no error", async () => {
    const out = await withClient({
      config: { ...green, security: "starttls", allowInsecureAuth: false },
      run: (client) => session({ client }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.supportsStarttls).toBe(false);
    expect(out.result.authAttempted).toBe(false);
    expect(out.result.ready).toBe(false);
    expect(out.result.tlsEstablished).toBe(false);
  });

  it("a closed port rejects quickly", async () => {
    const port = await freePort();
    await expect(
      new ImapHealthCheckStrategy().createClient({ config: { host: "127.0.0.1", port, security: "none", timeout: 2000 } }),
    ).rejects.toThrow();
  });
});

describeItService("dovecot", "imap: STARTTLS (Dovecot)", () => {
  it("upgrades with STARTTLS, verifies the certificate and signs in", async () => {
    setOutboundTrustProvider(async () => [CA_PEM]);
    const out = await withClient({ config: dove, run: (client) => session({ client }) });
    expect(out.error).toBeUndefined();
    expect(out.result.tlsEstablished).toBe(true);
    expect(out.result.certValid).toBe(true);
    expect(out.result.authenticated).toBe(true);
    expect(out.result.ready).toBe(true);
  });

  it("an untrusted CA with verification on fails the handshake", async () => {
    setOutboundTrustProvider(async () => []);
    await expect(
      new ImapHealthCheckStrategy().createClient({ config: { ...dove, timeout: 5000 } }),
    ).rejects.toThrow();
  });

  it("the implicit-TLS port works and a wrong password is a metric", async () => {
    setOutboundTrustProvider(async () => [CA_PEM]);
    const ok = await withClient({
      config: { ...dove, port: dovecot.imapsPort, security: "tls" },
      run: (client) => session({ client }),
    });
    expect(ok.result.authenticated).toBe(true);
    const bad = await withClient({
      config: { ...dove, port: dovecot.imapsPort, security: "tls", password: "wrong" },
      run: (client) => session({ client }),
    });
    expect(bad.error).toBeUndefined();
    expect(bad.result.authenticated).toBe(false);
  });
});
