import {
  SocketLineReader,
  connectGuardedTcp,
  connectGuardedTls,
  describeTlsPeer,
  upgradeToTls,
  type TlsTrust,
} from "@checkstack/net-probe-utils";
import type { Socket } from "node:net";
import type { TLSSocket } from "node:tls";
import type { Pop3MailboxOutcome, Pop3SessionInfo } from "./transport-client";

export interface Pop3ConnectOptions {
  host: string;
  port: number;
  security: "none" | "starttls" | "tls";
  username: string | undefined;
  password: string | undefined;
  allowInsecureAuth: boolean;
  trust: TlsTrust;
  timeoutMs: number;
}

/** A POP3 status line: `+OK text` or `-ERR text`. */
export interface Pop3Status {
  ok: boolean;
  text: string;
}

function parseStatus({ line }: { line: string }): Pop3Status {
  if (line.startsWith("+OK")) return { ok: true, text: line.slice(3).trim() };
  if (line.startsWith("-ERR")) return { ok: false, text: line.slice(4).trim() };
  throw new Error(`Malformed POP3 reply: ${line.slice(0, 80)}`);
}

export interface Pop3Session {
  info: Pop3SessionInfo;
  /** Maildrop totals (STAT). Throws on a closed connection or timeout. */
  stat(): Promise<Pop3MailboxOutcome>;
  dns: { dnsMs: number; connectMs: number; tlsMs: number | undefined };
  close(): Promise<void>;
}

const ms = ({ since }: { since: number }) => Math.max(0, Math.round(performance.now() - since));

/**
 * Open a POP3 session. A `-ERR` greeting, a missing STLS and a refused login
 * are the server's answers (in `info`); a refused connection, a timeout, a
 * malformed reply or an untrusted certificate (verification on) throw.
 */
export async function openPop3Session({
  options,
}: {
  options: Pop3ConnectOptions;
}): Promise<Pop3Session> {
  const started = performance.now();
  let socket: Socket;
  let tlsSocket: TLSSocket | undefined;
  let dnsMs: number;
  let connectMs: number;
  let tlsMs: number | undefined;
  if (options.security === "tls") {
    const connected = await connectGuardedTls({
      host: options.host,
      port: options.port,
      timeoutMs: options.timeoutMs,
      trust: options.trust,
    });
    socket = connected.socket;
    tlsSocket = connected.socket;
    ({ dnsMs, connectMs } = connected);
    tlsMs = connected.tlsMs;
  } else {
    const connected = await connectGuardedTcp({
      host: options.host,
      port: options.port,
      timeoutMs: options.timeoutMs,
    });
    socket = connected.socket;
    ({ dnsMs, connectMs } = connected);
  }
  let reader = new SocketLineReader(socket);
  const read = () => reader.readLine({ timeoutMs: options.timeoutMs });
  const send = async ({ line }: { line: string }): Promise<Pop3Status> => {
    socket.write(`${line}\r\n`);
    return parseStatus({ line: await read() });
  };
  const readMulti = async (): Promise<string[]> => {
    const lines = await reader.readReply({
      timeoutMs: options.timeoutMs,
      isLast: (line) => line === ".",
    });
    return lines
      .slice(0, -1)
      .map((line) => (line.startsWith("..") ? line.slice(1) : line));
  };
  const capa = async (): Promise<string[]> => {
    const status = await send({ line: "CAPA" });
    if (!status.ok) return [];
    const lines = await readMulti();
    return lines.map((entry) => (entry.split(/\s+/)[0] ?? "").toUpperCase());
  };

  try {
    const greeting = parseStatus({ line: await read() });
    const info: Pop3SessionInfo = {
      greeting: greeting.text,
      greetingOk: greeting.ok,
      capabilities: [],
      supportsStls: undefined,
      secure: tlsSocket !== undefined,
      tls: tlsSocket ? describeTlsPeer({ socket: tlsSocket }) : undefined,
      authAttempted: false,
      authSkippedReason: undefined,
      authenticated: false,
      authResponse: undefined,
      starttlsMissing: false,
      connectMs: ms({ since: started }),
      loginMs: undefined,
    };
    const finish = (): Pop3Session => ({
      info,
      dns: { dnsMs, connectMs, tlsMs },
      async stat() {
        const status = await send({ line: "STAT" });
        if (!status.ok) throw new Error(`STAT refused: ${status.text}`);
        const [count = "0", size = "0"] = status.text.split(/\s+/);
        return { messages: Number(count), sizeBytes: Number(size) };
      },
      async close() {
        try {
          socket.write("QUIT\r\n");
        } catch {
          // already closed
        }
        socket.destroy();
      },
    });
    if (!greeting.ok) return finish();

    info.capabilities = await capa();
    if (options.security === "starttls") {
      info.supportsStls = info.capabilities.includes("STLS");
      if (info.supportsStls) {
        const stls = await send({ line: "STLS" });
        if (stls.ok) {
          if (reader.detach().leftover) {
            throw new Error(
              "The server sent data before the TLS handshake finished; refusing to continue (possible STLS injection)",
            );
          }
          const upgraded = await upgradeToTls({
            socket,
            host: options.host,
            trust: options.trust,
            timeoutMs: options.timeoutMs,
          });
          socket = upgraded.socket;
          tlsMs = upgraded.tlsMs;
          reader = new SocketLineReader(socket);
          info.secure = true;
          info.tls = describeTlsPeer({ socket: upgraded.socket });
          info.capabilities = await capa();
        } else {
          info.starttlsMissing = true;
        }
      } else {
        info.starttlsMissing = true;
      }
    }

    const hasCredentials = options.username !== undefined && options.password !== undefined;
    if (info.starttlsMissing) {
      info.authSkippedReason =
        "The server does not offer STLS, so the credentials were not sent";
    } else if (!hasCredentials) {
      info.authSkippedReason = "No username and password are configured";
    } else if (!info.secure && !options.allowInsecureAuth) {
      info.authSkippedReason =
        "The connection is not encrypted, so the credentials were not sent";
    } else {
      info.authAttempted = true;
      const loginStarted = performance.now();
      const user = await send({ line: `USER ${(options.username as string).replaceAll(/[\r\n]/g, "")}` });
      const pass = user.ok
        ? await send({ line: `PASS ${(options.password as string).replaceAll(/[\r\n]/g, "")}` })
        : user;
      info.authenticated = pass.ok;
      if (!pass.ok) info.authResponse = pass.text;
      info.loginMs = ms({ since: loginStarted });
    }
    return finish();
  } catch (error) {
    socket.destroy();
    throw error;
  }
}
