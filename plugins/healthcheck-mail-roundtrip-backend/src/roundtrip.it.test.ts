import { expect, it } from "bun:test";
import { describeItService, itServices } from "@checkstack/test-utils-backend";
import { DeliveryCollector } from "./delivery-collector";
import { MailRoundTripHealthCheckStrategy } from "./strategy";

const { greenmail } = itServices;

const base = {
  smtpHost: greenmail.host,
  smtpPort: greenmail.smtpPort,
  smtpSecurity: "none",
  from: "probe@it.test",
  to: greenmail.account.address,
  imapHost: greenmail.host,
  imapPort: greenmail.imapPort,
  imapSecurity: "none",
  imapUsername: greenmail.account.user,
  imapPassword: greenmail.account.password,
  allowInsecureAuth: true,
  timeout: 8000,
};

async function run({
  config,
  collector = {},
}: {
  config?: Record<string, unknown>;
  collector?: Record<string, unknown>;
}) {
  const connected = await new MailRoundTripHealthCheckStrategy().createClient({ config: { ...base, ...config } });
  try {
    return await new DeliveryCollector().execute({
      config: { subjectPrefix: "Checkstack probe", maxWaitMs: 15_000, pollIntervalMs: 250, deleteProbe: true, ...collector },
      client: connected.client,
      pluginId: "healthcheck-mail-roundtrip",
    });
  } finally {
    await connected.close();
  }
}

describeItService("greenmail", "mail round trip: SMTP to IMAP (GreenMail)", () => {
  it("delivers the probe mail and reports deliveryMs", async () => {
    const out = await run({});
    expect(out.error).toBeUndefined();
    expect(out.result.accepted).toBe(true);
    expect(out.result.receiveLoginOk).toBe(true);
    expect(out.result.delivered).toBe(true);
    expect(out.result.deliveryMs).toBeGreaterThanOrEqual(0);
    expect(out.result.sendMs).toBeGreaterThanOrEqual(0);
  });

  it("a mail that never reaches the watched mailbox is delivered=false, not an error", async () => {
    const out = await run({ config: { to: "somebody-else@it.test" }, collector: { maxWaitMs: 1500, pollIntervalMs: 250 } });
    expect(out.error).toBeUndefined();
    expect(out.result.accepted).toBe(true);
    expect(out.result.delivered).toBe(false);
    expect(out.result.deliveryMs).toBeUndefined();
  });

  it("a refused mailbox login is a metric", async () => {
    const out = await run({ config: { imapPassword: "wrong" } });
    expect(out.error).toBeUndefined();
    expect(out.result.accepted).toBe(true);
    expect(out.result.receiveLoginOk).toBe(false);
    expect(out.result.delivered).toBe(false);
  });

  it("a refused sign-in at the sending server is accepted=false with the code", async () => {
    const out = await run({ config: { smtpUsername: greenmail.account.user, smtpPassword: "wrong" } });
    expect(out.error).toBeUndefined();
    expect(out.result.accepted).toBe(false);
    expect(out.result.smtpCode).toBe(535);
  });

  it("an unreachable sending server is a transport failure (collector error)", async () => {
    const out = await run({ config: { smtpPort: 1 , timeout: 2000 } });
    expect(out.error).toBeDefined();
  });
});
