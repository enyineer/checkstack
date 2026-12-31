import { describe, expect, it } from "bun:test";
import { auditConfigBounds } from "@checkstack/backend-api";
import { MailboxCollector } from "./mailbox-collector";
import { SessionCollector } from "./session-collector";
import { ImapHealthCheckStrategy } from "./strategy";

describe("IMAP strategy guards", () => {
  it("refuses a cloud-metadata address before connecting", async () => {
    await expect(
      new ImapHealthCheckStrategy().createClient({ config: { host: "169.254.169.254", port: 143, security: "none" } }),
    ).rejects.toThrow(/denied egress range/);
  });

  it("rejects an empty rendered host", async () => {
    await expect(
      new ImapHealthCheckStrategy().createClient({ config: { host: " " } }),
    ).rejects.toThrow(/Rendered host is empty/);
  });

  it("rejects an unknown security mode", () => {
    const schema = new ImapHealthCheckStrategy().config.schema;
    expect(schema.safeParse({ host: "h" }).success).toBe(true);
    expect(schema.safeParse({ host: "h", security: "ssl" }).success).toBe(false);
  });
});

describe("IMAP config bounds", () => {
  for (const [role, schema] of Object.entries({
    strategy: new ImapHealthCheckStrategy().config.schema,
    session: new SessionCollector().config.schema,
    mailbox: new MailboxCollector().config.schema,
  })) {
    it(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }
});

describe("IMAP aggregation", () => {
  it("merges mailbox existence and read time", () => {
    const collector = new MailboxCollector();
    const first = collector.mergeResult({
      existing: undefined,
      run: { status: "healthy", metadata: { mailboxExists: true, responseTimeMs: 100 } },
    });
    const second = collector.mergeResult({
      existing: first,
      run: { status: "unhealthy", metadata: { mailboxExists: false, responseTimeMs: 300 } },
    });
    expect(second.existsRate.rate).toBe(50);
    expect(second.avgResponseTimeMs.avg).toBe(200);
  });
});
