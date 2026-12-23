/**
 * Real-protocol tests: the SMTP strategy delivering to a real Mailpit server
 * (plain SMTP on 25025, REST API on 25026), read back through the Mailpit API.
 * A second Mailpit (`mailpit-tls`, STARTTLS on 25027, API on 25028) uses a
 * TEST-ONLY certificate signed by `test-fixtures/it/mailpit/it_test_only_ca.crt`
 * to cover the TLS paths.
 *
 * Each test uses a unique subject so tests never see each other's mail.
 */
import { type NotificationPayload } from "@checkstack/notification-backend-api";
import { afterAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createTransport } from "nodemailer";
import {
  createMockLogger,
  describeItService,
  freePort,
  itServices,
  waitFor,
} from "@checkstack/test-utils-backend";
import type { Logger } from "@checkstack/backend-api";

import { createSmtpStrategy, smtpStrategy } from "./index";

const logger = createMockLogger() as Logger;
const api = itServices.mailpit.apiUrl;

interface MailpitSummary {
  ID: string;
  From: { Name: string; Address: string };
  To: Array<{ Name: string; Address: string }>;
  Subject: string;
}
interface MailpitMessage extends MailpitSummary {
  Text: string;
  HTML: string;
}

const baseConfig = {
  host: itServices.mailpit.host,
  port: itServices.mailpit.smtpPort,
  secure: false,
  trustCheckstackCertificates: true,
  fromAddress: "checkstack@example.test",
  fromName: 'Check"stack Alerts',
};

let counter = 0;
const unique = (label: string) => `${label} ${Date.now().toString(36)}-${counter++}`;
const created: string[] = [];

async function findBySubject({ subject }: { subject: string }): Promise<MailpitSummary | undefined> {
  const response = await fetch(`${api}/api/v1/search?query=${encodeURIComponent(`subject:"${subject}"`)}`);
  const list = (await response.json()) as { messages: MailpitSummary[] };
  return list.messages.find((m) => m.Subject === subject);
}
async function waitForMail({ subject }: { subject: string }) {
  const summary = await waitFor({
    check: () => findBySubject({ subject }),
    timeoutMs: 8000,
    description: `mail "${subject}" in Mailpit`,
  });
  created.push(summary.ID);
  const message = (await (await fetch(`${api}/api/v1/message/${summary.ID}`)).json()) as MailpitMessage;
  const headers = (await (await fetch(`${api}/api/v1/message/${summary.ID}/headers`)).json()) as Record<string, string[]>;
  return { message, headers };
}

const send = ({
  notification,
  config = baseConfig,
  contact = "oncall@example.test",
}: {
  notification: NotificationPayload;
  config?: typeof baseConfig & { username?: string; password?: string };
  contact?: string;
}) =>
  smtpStrategy.send({
    user: { userId: "u1" },
    contact,
    notification,
    strategyConfig: config,
    userConfig: undefined,
    layoutConfig: { primaryColor: "#112233", footerText: "Sent by IT", logoUrl: undefined },
    logger,
  });

describeItService("mailpit", "notification-smtp against Mailpit", () => {
  afterAll(async () => {
    // Remove only what this file created (other suites share the instance).
    if (created.length > 0) {
      await fetch(`${api}/api/v1/messages`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ IDs: created }),
      });
    }
  });

  it("delivers from, to, subject, plain text and HTML with the action link", async () => {
    const subject = unique("Checkout is down");
    const result = await send({
      notification: {
        title: subject,
        body: "p95 latency is **above 5s**.\n\n- region eu\n- region us",
        importance: "critical",
        type: "healthcheck.alert",
        action: { label: "Open incident", url: "https://checkstack.example.test/incidents/42" },
        source: "Incidents",
        fields: [{ name: "Status", value: "Investigating" }],
        subjects: [{ kind: "catalog.system", id: "s1", name: "Checkout", url: "https://checkstack.example.test/systems/s1" }],
      },
    });
    expect(result.success).toBe(true);
    const { message, headers } = await waitForMail({ subject });

    expect(message.From.Address).toBe("checkstack@example.test");
    expect(message.From.Name).toBe('Check"stack Alerts');
    expect(message.To.map((t) => t.Address)).toEqual(["oncall@example.test"]);
    expect(message.Subject).toBe(subject);

    expect(message.Text).toContain(subject);
    expect(message.Text).toContain("above 5s");
    expect(message.Text).toContain("https://checkstack.example.test/incidents/42");
    expect(message.HTML).toContain("<strong>above 5s</strong>");
    expect(message.HTML).toMatch(/href="https:\/\/checkstack\.example\.test\/incidents\/42"/);
    expect(message.HTML).toContain("Open incident");
    expect(message.HTML).toContain("Investigating");
    expect(message.HTML).toContain("Checkout");
    expect(message.HTML).toContain("Sent by IT");

    // The Message-ID the strategy chose is what the server stored, and is returned as externalId.
    expect(result.externalId).toBe(headers["Message-Id"]![0]);
    expect(result.externalId).toMatch(/^<[\w-]+@example\.test>$/);
    expect(result.threadRoot).toBeUndefined();
  });

  it("escapes HTML in the title and body", async () => {
    const subject = unique("<script>alert(1)</script>");
    expect((await send({ notification: { title: subject, body: "<img src=x onerror=alert(1)>", importance: "info", type: "t" } })).success).toBe(true);
    const { message } = await waitForMail({ subject });
    expect(message.HTML).not.toContain("<script>alert(1)</script>");
    expect(message.HTML).not.toContain("<img src=x");
  });

  it("flattens line breaks in the title so a title cannot inject headers", async () => {
    const marker = unique("inject");
    const result = await send({
      notification: { title: `${marker}\r\nBcc: evil@example.test`, importance: "info", type: "t" },
    });
    expect(result.success).toBe(true);
    const subject = `${marker} Bcc: evil@example.test`;
    const { message, headers } = await waitForMail({ subject });
    expect(message.Subject).toBe(subject);
    expect(headers.Bcc).toBeUndefined();
  });

  it("threads follow-ups: the start mail becomes the root, updates reply with In-Reply-To and References", async () => {
    const subject = unique("Incident thread");
    const start = await send({
      notification: { title: subject, importance: "warning", type: "incident", thread: { event: "start", key: "incident.1" } },
    });
    expect(start.success).toBe(true);
    expect(start.threadRoot?.externalId).toBe(start.externalId);
    const root = start.threadRoot!;

    const update = await send({
      notification: { title: subject, body: "Update 1", importance: "warning", type: "incident", thread: { event: "update", key: "incident.1", root } },
    });
    expect(update.success).toBe(true);
    expect(update.threadRoot).toBeUndefined();

    const mails = await waitFor({
      check: async () => {
        const list = (await (await fetch(`${api}/api/v1/search?query=${encodeURIComponent(`subject:"${subject}"`)}`)).json()) as {
          messages: MailpitSummary[];
        };
        return list.messages.length === 2 ? list.messages : undefined;
      },
      timeoutMs: 8000,
      description: "two threaded mails",
    });
    for (const m of mails) created.push(m.ID);
    const all = await Promise.all(
      mails.map(async (m) => (await (await fetch(`${api}/api/v1/message/${m.ID}/headers`)).json()) as Record<string, string[]>),
    );
    const replyHeaders = all.find((h) => h["In-Reply-To"] !== undefined)!;
    expect(replyHeaders["In-Reply-To"]![0]).toBe(root.externalId);
    expect(replyHeaders.References![0]).toBe(root.externalId);
    const rootHeaders = all.find((h) => h["In-Reply-To"] === undefined)!;
    expect(rootHeaders["Message-Id"]![0]).toBe(root.externalId);
  });

  it("sends a digest as ONE email listing the held notifications", async () => {
    const marker = unique("digest");
    const result = await smtpStrategy.sendDigest!({
      user: { userId: "u1" },
      contact: "oncall@example.test",
      digest: {
        reason: "hourly",
        totalCount: 2,
        importance: "warning",
        windowStart: "2026-12-16T09:00:00.000Z",
        windowEnd: "2026-12-16T10:00:00.000Z",
        inboxUrl: "https://checkstack.example.test/notifications",
        items: [
          { title: `${marker} first`, importance: "warning", type: "t", action: { label: "Open", url: "https://checkstack.example.test/a" } },
          { title: `${marker} second`, importance: "info", type: "t" },
        ],
      },
      strategyConfig: baseConfig,
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    });
    expect(result.success).toBe(true);
    const subject = "Digest: 2 notifications";
    const { message } = await waitFor({
      check: async () => {
        const list = (await (await fetch(`${api}/api/v1/search?query=${encodeURIComponent(`"${marker} first"`)}`)).json()) as {
          messages: MailpitSummary[];
        };
        const hit = list.messages[0];
        if (!hit) return undefined;
        created.push(hit.ID);
        return { message: (await (await fetch(`${api}/api/v1/message/${hit.ID}`)).json()) as MailpitMessage };
      },
      timeoutMs: 8000,
      description: "digest mail",
    });
    expect(message.Subject).toBe(subject);
    expect(message.Text).toContain(`${marker} first`);
    expect(message.Text).toContain(`${marker} second`);
    expect(message.HTML).toContain("https://checkstack.example.test/notifications");
  });

  it("authenticates with username and password (Mailpit accepts any credentials)", async () => {
    const subject = unique("authenticated");
    const result = await send({
      notification: { title: subject, importance: "info", type: "t" },
      config: { ...baseConfig, username: "mailer", password: "pw" },
    });
    expect(result.success).toBe(true);
    const { message } = await waitForMail({ subject });
    expect(message.Subject).toBe(subject);
  });

  it("returns a delivery failure (not a throw) when the SMTP server is unreachable", async () => {
    const port = await freePort();
    const result = await send({
      notification: { title: "unreachable", importance: "info", type: "t" },
      config: { ...baseConfig, port },
    });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/ECONNREFUSED|connect/i);
  });

  it("reports missing host / fromAddress as a configuration error without connecting", async () => {
    const result = await send({
      notification: { title: "x", importance: "info", type: "t" },
      config: { ...baseConfig, host: "" },
    });
    expect(result).toEqual({ success: false, error: "Email is not set up yet. An admin needs to enter the mail server and the from address.", failure: "permanent" });
  });

});

const tls = itServices.mailpit.tls;
const testCa = readFileSync(
  join(import.meta.dir, "../../../test-fixtures/it/mailpit/it_test_only_ca.crt"),
  "utf8",
);
const tlsConfig = { ...baseConfig, port: tls.smtpPort };
const tlsMessage = ({ subject }: { subject: string }) => ({ title: subject, importance: "info" as const, type: "t" });

describeItService("mailpit", "notification-smtp TLS against Mailpit (STARTTLS, test-only CA)", () => {
  const createdTls: string[] = [];
  afterAll(async () => {
    if (createdTls.length > 0) {
      await fetch(`${tls.apiUrl}/api/v1/messages`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ IDs: createdTls }),
      });
    }
  });

  const sendWith = ({
    strategy,
    config,
    subject,
  }: {
    strategy: typeof smtpStrategy;
    config: typeof tlsConfig;
    subject: string;
  }) =>
    strategy.send({
      user: { userId: "u1" },
      contact: "oncall@example.test",
      notification: tlsMessage({ subject }),
      strategyConfig: config,
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    });

  // The strategy has no "allow self-signed" option, so a server whose
  // certificate is not publicly trusted is refused. Trust comes from the
  // transport (here the test CA through the strategy's transport seam).
  const trustingStrategy = createSmtpStrategy({
    createTransportFor: (config) =>
      createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure,
        // Fails the send unless the connection really upgraded via STARTTLS.
        requireTLS: true,
        tls: { ca: testCa },
      }),
  });

  it("delivers over STARTTLS when the certificate chains to a trusted CA", async () => {
    const subject = unique("starttls trusted");
    const result = await sendWith({ strategy: trustingStrategy, config: tlsConfig, subject });
    expect(result.success).toBe(true);
    const summary = await waitFor({
      check: async () => {
        const response = await fetch(`${tls.apiUrl}/api/v1/search?query=${encodeURIComponent(`subject:"${subject}"`)}`);
        const list = (await response.json()) as { messages: MailpitSummary[] };
        return list.messages.find((m) => m.Subject === subject);
      },
      timeoutMs: 8000,
      description: `mail "${subject}" in the TLS Mailpit`,
    });
    createdTls.push(summary.ID);
    expect(summary.To.map((t) => t.Address)).toEqual(["oncall@example.test"]);
  });

  it("refuses the server's certificate when it is not trusted (default transport)", async () => {
    const result = await sendWith({ strategy: smtpStrategy, config: tlsConfig, subject: unique("starttls untrusted") });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/self[- ]signed|unable to verify|certificate/i);
  });

  it("fails (not throws) when implicit TLS is requested on the STARTTLS port", async () => {
    const result = await sendWith({
      strategy: trustingStrategy,
      config: { ...tlsConfig, secure: true },
      subject: unique("implicit tls on starttls port"),
    });
    expect(result.success).toBe(false);
  });
});
