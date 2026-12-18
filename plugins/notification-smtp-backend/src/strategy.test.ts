import { describe, it, expect } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import {
  createSmtpStrategy,
  type SmtpMailOptions,
  type SmtpTransportLike,
} from "./index";

const logger: Logger = { info() {}, error() {}, warn() {}, debug() {} };
const config = {
  host: "smtp.example.com",
  port: 587,
  secure: false,
  fromAddress: "ops@example.com",
  trustCheckstackCertificates: true,
};

function setup({ fail = false }: { fail?: boolean } = {}) {
  const mails: SmtpMailOptions[] = [];
  const transport: SmtpTransportLike = {
    sendMail: async (options) => {
      if (fail) throw new Error("connection refused");
      mails.push(options);
      return { messageId: options.messageId };
    },
  };
  const strategy = createSmtpStrategy({ createTransportFor: () => transport });
  const send = (
    thread?: { event: "start" | "update" | "resolve"; root?: { externalId: string } },
  ) =>
    strategy.send({
      user: { userId: "u" },
      contact: "dev@example.com",
      notification: { title: "Incident", importance: "info", type: "n", thread },
      strategyConfig: config,
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    });
  return { mails, send, strategy };
}

describe("smtp threading", () => {
  it("gives every mail a Message-ID and returns it as the root on start", async () => {
    const { send, mails } = setup();
    const result = await send({ event: "start" });
    expect(mails[0]!.messageId).toMatch(/^<[\w-]+@example\.com>$/);
    expect(result.externalId).toBe(mails[0]!.messageId);
    expect(result.threadRoot).toEqual({ externalId: mails[0]!.messageId });
    expect(mails[0]!.inReplyTo).toBeUndefined();
  });

  it("replies to the root with In-Reply-To and References, same subject", async () => {
    const { send, mails } = setup();
    const result = await send({ event: "update", root: { externalId: "<root@example.com>" } });
    expect(mails[0]!.inReplyTo).toBe("<root@example.com>");
    expect(mails[0]!.references).toBe("<root@example.com>");
    expect(mails[0]!.subject).toBe("Incident");
    expect(result.threadRoot).toBeUndefined();
    await send({ event: "resolve", root: { externalId: "<root@example.com>" } });
    expect(mails[1]!.inReplyTo).toBe("<root@example.com>");
  });

  it("starts a new thread when the stored root is unusable", async () => {
    const { send, mails } = setup();
    const result = await send({ event: "update", root: { externalId: "garbage" } });
    expect(mails[0]!.inReplyTo).toBeUndefined();
    expect(result.threadRoot?.externalId).toBe(mails[0]!.messageId);
  });

  it("does not thread or return a root outside a thread", async () => {
    const { send } = setup();
    const result = await send();
    expect(result.success).toBe(true);
    expect(result.threadRoot).toBeUndefined();
  });

  it("reports transport failures and missing config", async () => {
    expect((await setup({ fail: true }).send()).success).toBe(false);
    const strategy = createSmtpStrategy();
    const result = await strategy.send({
      user: { userId: "u" },
      contact: "a@b.test",
      notification: { title: "T", importance: "info", type: "n" },
      strategyConfig: { port: 587, secure: false, trustCheckstackCertificates: true },
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    });
    expect(result.success).toBe(false);
  });
});

describe("smtp sendDigest", () => {
  it("sends one digest email without thread headers", async () => {
    const { strategy, mails } = setup();
    const result = await strategy.sendDigest!({
      user: { userId: "u" },
      contact: "dev@example.com",
      digest: {
        reason: "daily",
        items: [{ title: "A", importance: "info", type: "n" }],
        totalCount: 1,
        importance: "info",
        windowStart: "2026-05-01T00:00:00.000Z",
        windowEnd: "2026-05-01T09:00:00.000Z",
      },
      strategyConfig: config,
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    });
    expect(result.success).toBe(true);
    expect(result.threadRoot).toBeUndefined();
    expect(mails).toHaveLength(1);
    expect(mails[0]!.subject).toBe("Digest: 1 notification");
    expect(mails[0]!.inReplyTo).toBeUndefined();
  });
});
