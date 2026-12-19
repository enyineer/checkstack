import { describe, expect, it } from "bun:test";
import { auditConfigBounds } from "@checkstack/backend-api";
import { DeliveryCollector } from "./delivery-collector";
import { MailRoundTripHealthCheckStrategy } from "./strategy";

const hosts = {
  smtpHost: "smtp.example.test",
  imapHost: "imap.example.test",
  from: "a@example.test",
  to: "b@example.test",
  imapUsername: "u",
  imapPassword: "p",
};

describe("mail round trip guards", () => {
  it("refuses a cloud-metadata sending or receiving server", async () => {
    await expect(
      new MailRoundTripHealthCheckStrategy().createClient({ config: { ...hosts, smtpHost: "169.254.169.254" } }),
    ).rejects.toThrow(/denied egress range/);
    await expect(
      new MailRoundTripHealthCheckStrategy().createClient({ config: { ...hosts, smtpHost: "127.0.0.1", imapHost: "169.254.169.254" } }),
    ).rejects.toThrow(/denied egress range/);
  });

  it("rejects an empty rendered host", async () => {
    await expect(
      new MailRoundTripHealthCheckStrategy().createClient({ config: { ...hosts, smtpHost: " " } }),
    ).rejects.toThrow(/rendered host is empty/i);
  });
});

describe("mail round trip collector", () => {
  it("each run uses a unique subject", async () => {
    const subjects: string[] = [];
    const client = {
      exec: async (request: { subject: string }) => {
        subjects.push(request.subject);
        return { accepted: true, smtpCode: undefined, smtpMessage: undefined, receiveLoginOk: true, delivered: true, sendMs: 5, deliveryMs: 50 };
      },
    };
    const collector = new DeliveryCollector();
    const config = { subjectPrefix: "P", maxWaitMs: 1000, pollIntervalMs: 250, deleteProbe: true };
    await collector.execute({ config, client, pluginId: "x" });
    await collector.execute({ config, client, pluginId: "x" });
    expect(new Set(subjects).size).toBe(2);
  });

  it("an unreachable server is a collector error", async () => {
    const out = await new DeliveryCollector().execute({
      config: { subjectPrefix: "P", maxWaitMs: 1000, pollIntervalMs: 250, deleteProbe: true },
      client: { exec: async () => { throw new Error("connect ECONNREFUSED"); } },
      pluginId: "x",
    });
    expect(out.error).toContain("ECONNREFUSED");
  });

  it("aggregates delivery time and rate", () => {
    const collector = new DeliveryCollector();
    const first = collector.mergeResult({
      existing: undefined,
      run: { status: "healthy", metadata: { delivered: true, accepted: true, receiveLoginOk: true, deliveryMs: 100 } },
    });
    const second = collector.mergeResult({
      existing: first,
      run: { status: "unhealthy", metadata: { delivered: false, accepted: true, receiveLoginOk: true } },
    });
    expect(second.deliveredRate.rate).toBe(50);
    expect(second.avgDeliveryMs.avg).toBe(100);
  });
});

describe("mail round trip config bounds", () => {
  it("strategy and collector fields are described and bounded", () => {
    expect(auditConfigBounds({ schema: new MailRoundTripHealthCheckStrategy().config.schema })).toEqual([]);
    expect(auditConfigBounds({ schema: new DeliveryCollector().config.schema })).toEqual([]);
  });
});
