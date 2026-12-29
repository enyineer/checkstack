import { describe, expect, it } from "bun:test";
import net from "node:net";
import { freePort } from "@checkstack/test-utils-backend";
import { auditConfigBounds } from "@checkstack/backend-api";
import { MailboxCollector } from "./mailbox-collector";
import { openPop3Session } from "./pop3-session";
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

describe("POP3 replies", () => {
  const listen = async (capa: (socket: net.Socket) => void) => {
    const port = await freePort();
    const server = net.createServer((socket) => {
      socket.on("error", () => {});
      socket.write("+OK ready\r\n");
      socket.on("data", (data) => {
        if (data.toString().startsWith("CAPA")) capa(socket);
      });
    });
    await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
    const open = () =>
      openPop3Session({
        options: {
          host: "127.0.0.1",
          port,
          security: "none",
          username: undefined,
          password: undefined,
          allowInsecureAuth: false,
          trust: {},
          timeoutMs: 1000,
        },
      });
    return { open, server };
  };

  it("reads the capability list and undoes dot-stuffing", async () => {
    const { open, server } = await listen((socket) =>
      socket.write("+OK\r\nSTLS\r\n..X\r\nSASL PLAIN\r\n.\r\n"),
    );
    try {
      const session = await open();
      expect(session.info.capabilities).toEqual(["STLS", ".X", "SASL"]);
      await session.close();
    } finally {
      server.close();
    }
  });

  it("fails when a list never ends", async () => {
    const { open, server } = await listen((socket) => {
      socket.write("+OK\r\n");
      const timer = setInterval(() => socket.write("MORE\r\n"), 100);
      socket.on("close", () => clearInterval(timer));
    });
    try {
      await expect(open()).rejects.toThrow(/Timed out/);
    } finally {
      server.close();
    }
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
