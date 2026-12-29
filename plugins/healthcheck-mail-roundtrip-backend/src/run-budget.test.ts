import { afterEach, describe, expect, it } from "bun:test";
import net from "node:net";
import { DeliveryCollector } from "./delivery-collector";
import { MailRoundTripHealthCheckStrategy } from "./strategy";

const cleanups: Array<() => void> = [];
const state = { open: 0, searches: 0 };
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** Line-based in-process server; `answer` gets each command line. */
async function startServer({
  greeting,
  answer,
}: {
  greeting: string | undefined;
  answer: (line: string) => string;
}): Promise<number> {
  const server = net.createServer((socket) => {
    state.open += 1;
    socket.on("close", () => (state.open -= 1));
    socket.on("error", () => {});
    cleanups.push(() => socket.destroy());
    if (greeting !== undefined) socket.write(`${greeting}\r\n`);
    let buffered = "";
    socket.on("data", (chunk) => {
      buffered += chunk.toString();
      for (let end = buffered.indexOf("\r\n"); end !== -1; end = buffered.indexOf("\r\n")) {
        const reply = answer(buffered.slice(0, end));
        buffered = buffered.slice(end + 2);
        if (reply) socket.write(reply);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => server.close());
  const address = server.address();
  if (!address || typeof address !== "object") throw new Error("no address");
  return address.port;
}

/** Both servers; the mail shows up on search number `foundOnSearch`. */
async function startMailServers({ foundOnSearch = Infinity, smtpGreets = true }: { foundOnSearch?: number; smtpGreets?: boolean }) {
  state.open = 0;
  state.searches = 0;
  let inData = false;
  const smtpPort = await startServer({
    greeting: smtpGreets ? "220 ready" : undefined,
    answer: (line) => {
      if (inData) {
        if (line !== ".") return "";
        inData = false;
        return "250 queued\r\n";
      }
      if (line === "DATA") {
        inData = true;
        return "354 go ahead\r\n";
      }
      return line === "QUIT" ? "221 bye\r\n" : "250 ok\r\n";
    },
  });
  const imapPort = await startServer({
    greeting: "* OK [CAPABILITY IMAP4rev1] ready",
    answer: (line) => {
      const [tag, ...rest] = line.split(" ");
      const command = rest.join(" ").toUpperCase();
      let untagged = "";
      if (command.startsWith("CAPABILITY")) untagged = "* CAPABILITY IMAP4rev1\r\n";
      if (command.startsWith("LIST")) untagged = '* LIST () "/" INBOX\r\n';
      if (command.startsWith("SELECT")) untagged = "* 1 EXISTS\r\n* OK [UIDVALIDITY 1] ok\r\n* OK [UIDNEXT 9] ok\r\n";
      if (command.startsWith("UID SEARCH")) {
        state.searches += 1;
        untagged = state.searches >= foundOnSearch ? "* SEARCH 5\r\n" : "* SEARCH\r\n";
      }
      return `${untagged}${tag} OK done\r\n`;
    },
  });
  return { smtpPort, imapPort };
}

async function run({
  ports,
  timeout,
  maxWaitMs,
  signal,
}: {
  ports: { smtpPort: number; imapPort: number };
  timeout: number;
  maxWaitMs: number;
  signal?: AbortSignal;
}) {
  const { client } = await new MailRoundTripHealthCheckStrategy().createClient({
    config: {
      ...ports, smtpHost: "127.0.0.1", smtpSecurity: "none", from: "a@b.test", to: "c@d.test",
      imapHost: "127.0.0.1", imapSecurity: "none", imapUsername: "u", imapPassword: "p", allowInsecureAuth: true, timeout,
    },
    ...(signal ? { signal } : {}),
  });
  return new DeliveryCollector().execute({
    config: { subjectPrefix: "P", maxWaitMs, pollIntervalMs: 100, deleteProbe: false },
    client,
    pluginId: "healthcheck-mail-roundtrip",
  });
}

const until = async (ready: () => boolean) => {
  for (let i = 0; i < 200 && !ready(); i++) await Bun.sleep(10);
};

describe("the check timeout and the delivery wait", () => {
  it("by default leaves room for the whole wait", () => {
    const strategy = new MailRoundTripHealthCheckStrategy().config.schema.parse({
      smtpHost: "a", from: "a@b.test", to: "c@d.test", imapHost: "b", imapUsername: "u", imapPassword: "p",
    });
    const item = new DeliveryCollector().config.schema.parse({});
    expect(strategy.timeout).toBeGreaterThanOrEqual(item.maxWaitMs + 30_000);
  });

  it("a mail that does not arrive within the wait is delivered=false, not an error", async () => {
    const out = await run({ ports: await startMailServers({}), timeout: 5000, maxWaitMs: 400 });
    expect(out.error).toBeUndefined();
    expect(out.result).toMatchObject({ accepted: true, receiveLoginOk: true, delivered: false });
  });

  it("a stored check whose timeout is shorter still measures a mail that arrives before it", async () => {
    const out = await run({ ports: await startMailServers({ foundOnSearch: 3 }), timeout: 3000, maxWaitMs: 60_000 });
    expect(out.error).toBeUndefined();
    expect(out.result.delivered).toBe(true);
  });

  it("says why when the check timeout ends the wait early", async () => {
    const started = performance.now();
    const out = await run({ ports: await startMailServers({}), timeout: 1200, maxWaitMs: 60_000 });
    expect(out.error).toContain("Raise the check timeout");
    expect(performance.now() - started).toBeLessThan(1200);
  });
});

describe("an aborted run", () => {
  it("stops looking for the mail and closes the mailbox connection", async () => {
    const controller = new AbortController();
    const pending = run({ ports: await startMailServers({}), timeout: 60_000, maxWaitMs: 50_000, signal: controller.signal });
    await until(() => state.searches >= 2);
    controller.abort();
    expect((await pending).error).toBeDefined();
    await until(() => state.open === 0);
    expect(state.open).toBe(0);
    const searches = state.searches;
    await Bun.sleep(300);
    expect(state.searches).toBe(searches);
  });

  it("stops a send that hangs", async () => {
    const controller = new AbortController();
    const pending = run({ ports: await startMailServers({ smtpGreets: false }), timeout: 60_000, maxWaitMs: 50_000, signal: controller.signal });
    await until(() => state.open === 1);
    controller.abort();
    expect((await pending).error).toBeDefined();
    await until(() => state.open === 0);
    expect(state.open).toBe(0);
  });
});
