import { afterEach, describe, expect, it } from "bun:test";
import net from "node:net";
import { auditConfigBounds } from "@checkstack/backend-api";
import { evaluateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
import { freePort } from "@checkstack/test-utils-backend";
import { AuthCollector } from "./auth-collector";
import { RecipientCollector } from "./recipient-collector";
import { SessionCollector } from "./session-collector";
import { parseEhloCapabilities } from "./smtp-protocol";
import { SmtpHealthCheckStrategy } from "./strategy";

type Handler = (args: { line: string; socket: net.Socket }) => string | undefined;

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** A scripted in-process SMTP server: `greeting` first, then `handler` per command line. */
async function startServer({
  greeting = "220 test ESMTP ready",
  handler,
}: {
  greeting?: string | undefined;
  handler: Handler;
}) {
  const port = await freePort();
  const server = net.createServer((socket) => {
    socket.on("error", () => {});
    if (greeting !== undefined) socket.write(`${greeting}\r\n`);
    let buffered = "";
    socket.on("data", (chunk) => {
      buffered += chunk.toString();
      let index = buffered.indexOf("\r\n");
      while (index !== -1) {
        const line = buffered.slice(0, index);
        buffered = buffered.slice(index + 2);
        const reply = handler({ line, socket });
        if (reply !== undefined) socket.write(`${reply}\r\n`);
        index = buffered.indexOf("\r\n");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  cleanups.push(() => server.close());
  return { port };
}

const EHLO_PLAIN = "250-test\r\n250-SIZE 1048576\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME";

async function connect({ port, extra = {} }: { port: number; extra?: Record<string, unknown> }) {
  return new SmtpHealthCheckStrategy().createClient({
    config: { host: "127.0.0.1", port, security: "none", timeout: 1500, ...extra },
  });
}

function verdict({
  rules,
  result,
}: {
  rules: Array<{ field: string; operator: string; value?: string | number | boolean }>;
  result: Record<string, unknown>;
}) {
  return evaluateAssertionSet({ set: normalizeAssertionSet(rules), result }).verdict;
}

describe("SMTP EHLO parsing", () => {
  it("extracts keywords, AUTH mechanisms and SIZE", () => {
    const caps = parseEhloCapabilities({
      lines: ["mail.example", "STARTTLS", "AUTH LOGIN PLAIN", "SIZE 35882577", "8BITMIME"],
    });
    expect(caps.supportsStarttls).toBe(true);
    expect(caps.authMechanisms).toEqual(["LOGIN", "PLAIN"]);
    expect(caps.maxMessageSizeBytes).toBe(35_882_577);
    expect(caps.keywords).toContain("8BITMIME");
  });
});

describe("SMTP transport-failure vs metric", () => {
  it("a 554 banner is a completed conversation: bannerCode is a metric, ready is false, no error", async () => {
    const { port } = await startServer({ greeting: "554 no service for you", handler: () => undefined });
    const connected = await connect({ port });
    const out = await new SessionCollector().execute({ config: {}, client: connected.client, pluginId: "x" });
    await connected.close();
    expect(out.error).toBeUndefined();
    expect(out.result.bannerCode).toBe(554);
    expect(out.result.ready).toBe(false);
    expect(verdict({ rules: [{ field: "bannerCode", operator: "equals", value: 554 }], result: out.result })).toBe("healthy");
  });

  it("an EHLO refusal (421) is a metric", async () => {
    const { port } = await startServer({ handler: ({ line }) => (line.startsWith("EHLO") ? "421 too busy" : undefined) });
    const connected = await connect({ port });
    const out = await new SessionCollector().execute({ config: {}, client: connected.client, pluginId: "x" });
    await connected.close();
    expect(out.error).toBeUndefined();
    expect(out.result.ehloCode).toBe(421);
    expect(out.result.ready).toBe(false);
  });

  it("falls back to HELO when the server rejects EHLO with 502", async () => {
    const seen: string[] = [];
    const { port } = await startServer({
      handler: ({ line }) => {
        seen.push(line);
        if (line.startsWith("EHLO")) return "502 unknown";
        if (line.startsWith("HELO")) return "250 hello";
        return undefined;
      },
    });
    const connected = await connect({ port });
    const out = await new SessionCollector().execute({ config: {}, client: connected.client, pluginId: "x" });
    await connected.close();
    expect(out.result.ready).toBe(true);
    expect(seen.some((line) => line.startsWith("HELO"))).toBe(true);
  });

  it("a refused STARTTLS (454) keeps the session in plain text and reports the code", async () => {
    const { port } = await startServer({
      handler: ({ line }) => {
        if (line.startsWith("EHLO")) return "250-test\r\n250 STARTTLS";
        if (line === "STARTTLS") return "454 TLS not available";
        return undefined;
      },
    });
    const connected = await connect({ port, extra: { security: "starttls" } });
    const out = await new SessionCollector().execute({ config: {}, client: connected.client, pluginId: "x" });
    await connected.close();
    expect(out.error).toBeUndefined();
    expect(out.result.supportsStarttls).toBe(true);
    expect(out.result.starttlsCode).toBe(454);
    expect(out.result.tlsEstablished).toBe(false);
  });

  it("refuses the connection when the server injects data before the TLS handshake", async () => {
    const { port } = await startServer({
      handler: ({ line, socket }) => {
        if (line.startsWith("EHLO")) return "250-test\r\n250 STARTTLS";
        if (line === "STARTTLS") {
          socket.write("220 go ahead\r\n250 injected after the 220\r\n");
          return undefined;
        }
        return undefined;
      },
    });
    await expect(connect({ port, extra: { security: "starttls" } })).rejects.toThrow(/before the TLS handshake/);
  });

  it("a connection closed mid-conversation rejects createClient (transport failure)", async () => {
    const { port } = await startServer({
      handler: ({ line, socket }) => {
        if (line.startsWith("EHLO")) socket.destroy();
        return undefined;
      },
    });
    await expect(connect({ port })).rejects.toThrow();
  });

  it("a server that never sends a banner times out (transport failure)", async () => {
    const { port } = await startServer({ greeting: undefined, handler: () => undefined });
    const started = Date.now();
    await expect(connect({ port, extra: { timeout: 300 } })).rejects.toThrow(/Timed out/);
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it("a malformed reply is a transport failure", async () => {
    const { port } = await startServer({ greeting: "hello there", handler: () => undefined });
    await expect(connect({ port })).rejects.toThrow(/Malformed SMTP reply/);
  });

  it("refuses a cloud-metadata address before connecting", async () => {
    await expect(connect({ port: 25, extra: { host: "169.254.169.254" } })).rejects.toThrow(/denied egress range/);
  });

  it("rejects an empty rendered host", async () => {
    await expect(connect({ port: 25, extra: { host: "  " } })).rejects.toThrow(/Rendered host is empty/);
  });
});

describe("SMTP replies without an end", () => {
  it("fails the run within the timeout when lines keep coming", async () => {
    const { port } = await startServer({
      handler: ({ line, socket }) => {
        if (!line.startsWith("EHLO")) return;
        const timer = setInterval(() => socket.write("250-more\r\n"), 100);
        socket.on("close", () => clearInterval(timer));
        return;
      },
    });
    const started = performance.now();
    await expect(connect({ port, extra: { timeout: 1000 } })).rejects.toThrow(/Timed out/);
    expect(performance.now() - started).toBeLessThan(4000);
  });
});

describe("SMTP auth and envelope", () => {
  it("AUTH LOGIN works when only LOGIN is offered, and 535 is a metric", async () => {
    const steps: string[] = [];
    const { port } = await startServer({
      handler: ({ line }) => {
        steps.push(line);
        if (line.startsWith("EHLO")) return "250-test\r\n250 AUTH LOGIN";
        if (line === "AUTH LOGIN") return "334 VXNlcm5hbWU6";
        if (line === Buffer.from("user").toString("base64")) return "334 UGFzc3dvcmQ6";
        if (line === Buffer.from("bad").toString("base64")) return "535 5.7.8 rejected";
        return undefined;
      },
    });
    const connected = await connect({
      port,
      extra: { username: "user", password: "bad", allowInsecureAuth: true },
    });
    const out = await new AuthCollector().execute({ config: {}, client: connected.client, pluginId: "x" });
    await connected.close();
    expect(out.error).toBeUndefined();
    expect(out.result.mechanism).toBe("LOGIN");
    expect(out.result.authCode).toBe(535);
    expect(out.result.authenticated).toBe(false);
  });

  it("skips AUTH when the server offers none or no credentials are set", async () => {
    const { port } = await startServer({ handler: ({ line }) => (line.startsWith("EHLO") ? "250-test\r\n250 8BITMIME" : undefined) });
    const noMechanism = await connect({ port, extra: { username: "u", password: "p", allowInsecureAuth: true } });
    const first = await new AuthCollector().execute({ config: {}, client: noMechanism.client, pluginId: "x" });
    await noMechanism.close();
    expect(first.result.attempted).toBe(false);
    expect(first.result.skippedReason).toContain("does not offer AUTH");
    const noCreds = await connect({ port });
    const second = await new AuthCollector().execute({ config: {}, client: noCreds.client, pluginId: "x" });
    await noCreds.close();
    expect(second.result.skippedReason).toContain("No username");
  });

  it("a refused recipient (550) is a metric: rcptAccepted false, rcptCode 550, no error", async () => {
    const { port } = await startServer({
      handler: ({ line }) => {
        if (line.startsWith("EHLO")) return EHLO_PLAIN;
        if (line.startsWith("MAIL FROM")) return "250 ok";
        if (line.startsWith("RCPT TO")) return "550 5.1.1 no such user";
        if (line === "RSET") return "250 reset";
        return undefined;
      },
    });
    const connected = await connect({ port });
    const out = await new RecipientCollector().execute({
      config: { from: "a@b.test", to: "nobody@example.test" },
      client: connected.client,
      pluginId: "x",
    });
    await connected.close();
    expect(out.error).toBeUndefined();
    expect(out.result.rcptAccepted).toBe(false);
    expect(out.result.rcptCode).toBe(550);
    expect(verdict({ rules: [{ field: "rcptCode", operator: "equals", value: 550 }], result: out.result })).toBe("healthy");
  });

  it("gives every item its own answers when several share the session", async () => {
    // Like a real server: a second MAIL FROM inside a transaction is refused.
    let inTransaction = false;
    const { port } = await startServer({
      handler: ({ line }) => {
        if (line.startsWith("EHLO")) return EHLO_PLAIN;
        if (line.startsWith("AUTH PLAIN")) return inTransaction ? "503 not now" : "235 welcome";
        if (line.startsWith("MAIL FROM")) {
          if (inTransaction) return "503 nested MAIL command";
          inTransaction = true;
          return "250 ok";
        }
        if (line.startsWith("RCPT TO")) return line.includes("nobody") ? "550 no such user" : "250 ok";
        if (line === "RSET") {
          inTransaction = false;
          return "250 reset";
        }
        return undefined;
      },
    });
    const { client, close } = await connect({
      port,
      extra: { username: "u", password: "p", allowInsecureAuth: true },
    });
    const recipient = (to: string) =>
      new RecipientCollector().execute({ config: { from: "a@b.test", to }, client, pluginId: "x" });
    const [refused, accepted, auth, again] = await Promise.all([
      recipient("nobody@b.test"),
      recipient("someone@b.test"),
      new AuthCollector().execute({ config: {}, client, pluginId: "x" }),
      recipient("someone@b.test"),
    ]);
    await close();
    expect(refused?.result).toMatchObject({ mailFromCode: 250, rcptCode: 550 });
    expect(accepted?.result).toMatchObject({ mailFromCode: 250, rcptCode: 250 });
    expect(auth?.result.authenticated).toBe(true);
    expect(again?.result).toMatchObject({ mailFromCode: 250, rcptCode: 250 });
  });

  it("strips CR/LF and angle brackets from addresses (no command injection)", async () => {
    const seen: string[] = [];
    const { port } = await startServer({
      handler: ({ line }) => {
        seen.push(line);
        if (line.startsWith("EHLO")) return EHLO_PLAIN;
        if (line.startsWith("MAIL FROM")) return "250 ok";
        if (line.startsWith("RCPT TO")) return "250 ok";
        if (line === "RSET") return "250 reset";
        return undefined;
      },
    });
    const connected = await connect({ port });
    await new RecipientCollector().execute({
      config: { from: "a@b.test", to: "x@y.test>\r\nDATA\r\n<" },
      client: connected.client,
      pluginId: "x",
    });
    await connected.close();
    expect(seen).not.toContain("DATA");
    expect(seen.find((line) => line.startsWith("RCPT TO"))).toBe("RCPT TO:<x@y.testDATA>");
  });

  it("a connection dropped during AUTH is a collector error (transport failure)", async () => {
    const { port } = await startServer({
      handler: ({ line, socket }) => {
        if (line.startsWith("EHLO")) return "250-test\r\n250 AUTH PLAIN";
        if (line.startsWith("AUTH")) socket.destroy();
        return undefined;
      },
    });
    const connected = await connect({ port, extra: { username: "u", password: "p", allowInsecureAuth: true } });
    const out = await new AuthCollector().execute({ config: {}, client: connected.client, pluginId: "x" });
    await connected.close();
    expect(out.error).toBeDefined();
    expect(out.result.authenticated).toBe(false);
  });
});

describe("SMTP aggregation", () => {
  it("merges readiness and response time", () => {
    const collector = new SessionCollector();
    const first = collector.mergeResult({
      existing: undefined,
      run: { status: "healthy", metadata: { ready: true, responseTimeMs: 100, tlsEstablished: true } },
    });
    const second = collector.mergeResult({
      existing: first,
      run: { status: "unhealthy", metadata: { ready: false, responseTimeMs: 300, tlsEstablished: false } },
    });
    expect(second.readyRate.rate).toBe(50);
    expect(second.avgResponseTimeMs.avg).toBe(200);
  });
});

describe("SMTP config bounds", () => {
  for (const [role, schema] of Object.entries({
    strategy: new SmtpHealthCheckStrategy().config.schema,
    session: new SessionCollector().config.schema,
    auth: new AuthCollector().config.schema,
    recipient: new RecipientCollector().config.schema,
  })) {
    it(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }

  it("rejects an unknown security mode and an over-long host", () => {
    const schema = new SmtpHealthCheckStrategy().config.schema;
    expect(schema.safeParse({ host: "h", security: "starttls" }).success).toBe(true);
    expect(schema.safeParse({ host: "h", security: "ssl" }).success).toBe(false);
    expect(schema.safeParse({ host: "x".repeat(254) }).success).toBe(false);
  });
});
