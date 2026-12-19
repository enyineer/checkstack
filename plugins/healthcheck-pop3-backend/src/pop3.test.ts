import { describe, expect, it } from "bun:test";
import { auditConfigBounds } from "@checkstack/backend-api";
import { MailboxCollector } from "./mailbox-collector";
import { SessionCollector } from "./session-collector";
import { Pop3HealthCheckStrategy } from "./strategy";

describe("POP3 strategy guards", () => {
  it("refuses a cloud-metadata address before connecting", async () => {
    await expect(
      new Pop3HealthCheckStrategy().createClient({ config: { host: "169.254.169.254", port: 110, security: "none" } }),
    ).rejects.toThrow(/denied egress range/);
  });
  it("rejects an empty rendered host", async () => {
    await expect(new Pop3HealthCheckStrategy().createClient({ config: { host: " " } })).rejects.toThrow(/Rendered host is empty/);
  });
  it("an empty maildrop and a failed STAT: STAT with no session is a collector error, never a crash", async () => {
    const collector = new MailboxCollector();
    const out = await collector.execute({
      config: {},
      client: { exec: async () => { throw new Error("connection reset"); } },
      pluginId: "x",
    });
    expect(out.error).toContain("connection reset");
    const zero = await collector.execute({
      config: {},
      client: { exec: async () => ({ action: "mailbox" as const, mailbox: { messages: 0, sizeBytes: 0 } }) },
      pluginId: "x",
    });
    expect(zero.error).toBeUndefined();
    expect(zero.result.messages).toBe(0);
  });
});

describe("POP3 config bounds", () => {
  for (const [role, schema] of Object.entries({
    strategy: new Pop3HealthCheckStrategy().config.schema,
    session: new SessionCollector().config.schema,
    mailbox: new MailboxCollector().config.schema,
  })) {
    it(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }
});
