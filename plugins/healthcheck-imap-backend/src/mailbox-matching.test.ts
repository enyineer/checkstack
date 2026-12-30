import { afterEach, describe, expect, it } from "bun:test";
import net from "node:net";
import { MailboxCollector } from "./mailbox-collector";
import { ImapHealthCheckStrategy } from "./strategy";

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

interface Message {
  uid: number;
  arrived: Date;
  /** The date the server stored, in its own time zone (what SINCE compares). */
  storedDay: string;
}

/** INTERNALDATE as a server five hours behind UTC writes it. */
function atMinusFive({ uid, arrived }: { uid: number; arrived: Date }): Message & { internalDate: string } {
  const local = new Date(arrived.getTime() - 5 * 3_600_000);
  const months = "JanFebMarAprMayJunJulAugSepOctNovDec";
  const month = months.slice(local.getUTCMonth() * 3, local.getUTCMonth() * 3 + 3);
  const day = String(local.getUTCDate()).padStart(2, "0");
  return {
    uid,
    arrived,
    storedDay: local.toISOString().slice(0, 10),
    internalDate: `${day}-${month}-${local.getUTCFullYear()} ${local.toISOString().slice(11, 19)} -0500`,
  };
}

/** A scripted in-process IMAP server without the WITHIN extension. */
async function startServer({
  messages,
  refuseSearch = false,
}: {
  messages: ReturnType<typeof atMinusFive>[];
  refuseSearch?: boolean;
}) {
  const searches: string[] = [];
  const longestLine = { value: 0 };
  const server = net.createServer((socket) => {
    socket.on("error", () => {});
    cleanups.push(() => socket.destroy());
    socket.write("* OK [CAPABILITY IMAP4rev1] ready\r\n");
    let buffered = "";
    socket.on("data", (chunk) => {
      buffered += chunk.toString();
      for (let end = buffered.indexOf("\r\n"); end !== -1; end = buffered.indexOf("\r\n")) {
        const line = buffered.slice(0, end);
        buffered = buffered.slice(end + 2);
        longestLine.value = Math.max(longestLine.value, line.length);
        const [tag, ...rest] = line.split(" ");
        const command = rest.join(" ").toUpperCase();
        if (command.startsWith("CAPABILITY")) socket.write("* CAPABILITY IMAP4rev1\r\n");
        else if (command.startsWith("LIST")) socket.write('* LIST () "/" INBOX\r\n');
        else if (command.startsWith("EXAMINE")) {
          socket.write(`* ${messages.length} EXISTS\r\n* OK [UIDVALIDITY 1] ok\r\n* OK [UIDNEXT 99999] ok\r\n`);
        } else if (command.startsWith("STATUS")) socket.write("* STATUS INBOX (UNSEEN 0)\r\n");
        else if (command.startsWith("UID SEARCH")) {
          searches.push(command);
          if (refuseSearch) {
            socket.write(`${tag} NO search is not allowed\r\n`);
            continue;
          }
          const since = /SINCE "?(\d+-\w+-\d+)"?/.exec(command)?.[1];
          const day = since === undefined ? "" : new Date(`${since} UTC`).toISOString().slice(0, 10);
          const found = messages.filter((message) => message.storedDay >= day);
          socket.write(`* SEARCH ${found.map((message) => message.uid).join(" ")}\r\n`);
        } else if (command.startsWith("UID FETCH")) {
          const wanted = new Set((rest[2] ?? "").split(",").flatMap((part) => {
            const [from, to] = part.split(":").map(Number);
            return Array.from({ length: (to ?? from ?? 0) - (from ?? 0) + 1 }, (_, i) => (from ?? 0) + i);
          }));
          socket.write(
            messages
              .map((message, index) =>
                wanted.has(message.uid)
                  ? `* ${index + 1} FETCH (UID ${message.uid} INTERNALDATE "${message.internalDate}")\r\n`
                  : "",
              )
              .join(""),
          );
        }
        socket.write(`${tag} OK done\r\n`);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => server.close());
  const address = server.address();
  if (!address || typeof address !== "object") throw new Error("no address");
  return { port: address.port, searches, longestLine };
}

async function readMailbox({ port, config }: { port: number; config: Record<string, unknown> }) {
  const { client, close } = await new ImapHealthCheckStrategy().createClient({
    config: {
      host: "127.0.0.1", port, security: "none", username: "u", password: "p", allowInsecureAuth: true, timeout: 3000,
    },
  });
  const collector = new MailboxCollector();
  const out = await collector.execute({
    config: collector.config.schema.parse(config),
    client,
    pluginId: "healthcheck-imap",
  });
  await close();
  expect(out.error).toBeUndefined();
  return out.result;
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

describe("matching messages of a large mailbox", () => {
  const messages = Array.from({ length: 1800 }, (_, index) =>
    // The 1200 latest arrived within the last hour.
    atMinusFive({ uid: index + 1, arrived: minutesAgo(index < 600 ? 300 : 30) }),
  );

  it("counts every match without an age limit", async () => {
    const { port } = await startServer({ messages });
    const result = await readMailbox({ port, config: { subject: "order" } });
    expect(result.matchingCount).toBe(1800);
    expect(result.newestMatchAgeSeconds).toBeGreaterThanOrEqual(1799);
    expect(result.newestMatchAgeSeconds).toBeLessThan(1900);
  });

  it("counts every match within the age limit", async () => {
    const { port, longestLine } = await startServer({ messages });
    const result = await readMailbox({ port, config: { maxAgeMinutes: 60 } });
    expect(result.matchingCount).toBe(1200);
    // Asked for in parts: servers limit the length of a command line.
    expect(longestLine.value).toBeLessThan(8000);
  });
});

describe("an age limit on a server behind UTC", () => {
  it("asks for one day more, so mail stored under yesterday's date is found", async () => {
    // "Yesterday" for the server whatever the time of day this test runs at.
    const arrived = minutesAgo(5);
    const recent = { ...atMinusFive({ uid: 7, arrived }), storedDay: new Date(arrived.getTime() - 86_400_000).toISOString().slice(0, 10) };
    const { port, searches } = await startServer({ messages: [recent] });
    const result = await readMailbox({ port, config: { maxAgeMinutes: 1 + 5 } });
    expect(searches[0]).toContain("SINCE");
    expect(result.matchingCount).toBe(1);
  });
});

describe("a search the server refuses", () => {
  it("leaves the count unknown and keeps the rest of the mailbox", async () => {
    const { port } = await startServer({ messages: [], refuseSearch: true });
    const result = await readMailbox({ port, config: { subject: "order" } });
    expect(result).toMatchObject({ mailboxExists: true, searchRefused: true });
    expect(result.matchingCount).toBeUndefined();
  });
});
