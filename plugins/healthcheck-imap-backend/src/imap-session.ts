import { extractErrorMessage } from "@checkstack/common";
import net, { type Socket } from "node:net";
import tls, { type TLSSocket } from "node:tls";
import { ImapFlow, type ImapTransport } from "imapflow";
import { describeTlsPeer } from "@checkstack/net-probe-utils";
import type {
  ImapMailboxFilter,
  ImapMailboxOutcome,
  ImapSessionInfo,
} from "./transport-client";

export interface ImapConnectOptions {
  /** The guard-validated address the connection is pinned to. */
  ip: string;
  family: 4 | 6;
  /** The configured host name (SNI and certificate verification). */
  host: string;
  port: number;
  security: "none" | "starttls" | "tls";
  username: string | undefined;
  password: string | undefined;
  allowInsecureAuth: boolean;
  rejectUnauthorized: boolean;
  ca: string[] | undefined;
  timeoutMs: number;
}

export interface ImapSession {
  client: ImapFlow;
  info: ImapSessionInfo;
  close(): Promise<void>;
}

interface ErrorFacts {
  code: string | undefined;
  authenticationFailed: boolean;
  tlsFailed: boolean;
  responseStatus: string | undefined;
  responseText: string | undefined;
  message: string;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function factsOf({ error }: { error: unknown }): ErrorFacts {
  const record = (typeof error === "object" && error !== null ? error : {}) as Record<string, unknown>;
  return {
    code: text(record.code),
    authenticationFailed: record.authenticationFailed === true,
    tlsFailed: record.tlsFailed === true,
    responseStatus: text(record.responseStatus),
    responseText: text(record.responseText),
    message: extractErrorMessage(error),
  };
}

function isIpLiteral({ host }: { host: string }): boolean {
  return net.isIP(host) !== 0;
}

/**
 * Open an IMAP session: connect (pinned to the validated address), upgrade
 * (STARTTLS) and sign in. A refused login or a server that lacks STARTTLS is
 * the server's answer and comes back in `info`; anything that stops the
 * conversation (refused connection, timeout, bad certificate) throws.
 */
export async function openImapSession({
  options,
}: {
  options: ImapConnectOptions;
}): Promise<ImapSession> {
  const sockets: Socket[] = [];
  let connectedAt: number | undefined;
  const started = performance.now();
  const tlsOptions = {
    rejectUnauthorized: options.rejectUnauthorized,
    ...(options.ca ? { ca: options.ca } : {}),
  };
  const sni = isIpLiteral({ host: options.host }) ? undefined : options.host;

  // The transport pins every connection (and the STARTTLS upgrade) to the
  // address the egress guard validated, and keeps the sockets so the
  // certificate can be read even when the login is then refused.
  const transport: ImapTransport = {
    connect({ port, secure }, onConnect) {
      const socket: Socket = secure
        ? tls.connect(
            {
              host: options.ip,
              port,
              ...(sni === undefined ? {} : { servername: sni }),
              ...tlsOptions,
            },
            () => {
              connectedAt = performance.now();
              onConnect();
            },
          )
        : net.connect({ host: options.ip, port, family: options.family }, () => {
            connectedAt = performance.now();
            onConnect();
          });
      sockets.push(socket);
      return socket;
    },
    upgrade(plain, _destination, onSecure) {
      const secured = tls.connect(
        {
          socket: plain as Socket,
          ...(sni === undefined ? {} : { servername: sni }),
          ...tlsOptions,
        },
        onSecure,
      );
      sockets.push(secured);
      return secured;
    },
  };

  const canSendCredentials =
    options.username !== undefined &&
    options.password !== undefined &&
    (options.security !== "none" || options.allowInsecureAuth);
  let authSkippedReason: string | undefined;
  if (!canSendCredentials) {
    authSkippedReason =
      options.username === undefined || options.password === undefined
        ? "No username and password are configured"
        : "The connection is not encrypted, so the credentials were not sent";
  }

  const client = new ImapFlow({
    host: options.host,
    port: options.port,
    secure: options.security === "tls",
    doSTARTTLS: options.security === "starttls" ? true : false,
    transport,
    ...(sni === undefined ? {} : { servername: sni }),
    tls: tlsOptions,
    logger: false,
    connectionTimeout: options.timeoutMs,
    greetingTimeout: options.timeoutMs,
    socketTimeout: options.timeoutMs,
    disableAutoIdle: true,
    ...(canSendCredentials
      ? { auth: { user: options.username as string, pass: options.password as string } }
      : {}),
  });
  // An error while connect() is pending rejects connect(); one after it must
  // not crash the process.
  client.on("error", () => {});

  let failure: ErrorFacts | undefined;
  try {
    await client.connect();
  } catch (error) {
    const facts = factsOf({ error });
    const missingStarttls =
      facts.tlsFailed && /does not support STARTTLS/i.test(facts.message);
    if (!facts.authenticationFailed && !missingStarttls) {
      client.close();
      throw error;
    }
    failure = facts;
  }
  const total = Math.max(0, Math.round(performance.now() - started));
  const connectMs = Math.max(
    0,
    Math.round((connectedAt ?? performance.now()) - started),
  );

  const tlsSocket = sockets.findLast((socket): socket is TLSSocket => socket instanceof tls.TLSSocket);
  const peer = tlsSocket && tlsSocket.getPeerCertificate().valid_to
    ? describeTlsPeer({ socket: tlsSocket })
    : undefined;
  const missingStarttls = failure?.tlsFailed === true;
  const authenticated = failure === undefined && canSendCredentials;
  const attempted = canSendCredentials && !missingStarttls;
  const info: ImapSessionInfo = {
    greeting: client.greeting,
    capabilities: [...client.capabilities.keys()].map((key) => key.toUpperCase()),
    supportsStarttls: missingStarttls
      ? false
      : options.security === "starttls"
        ? true
        : undefined,
    secure: Boolean(client.secureConnection),
    tls: peer,
    authAttempted: attempted,
    authSkippedReason: missingStarttls
      ? "The server does not offer STARTTLS, so the credentials were not sent"
      : authSkippedReason,
    authenticated,
    authResponse:
      attempted && failure
        ? (failure.responseText ?? failure.message)
        : undefined,
    starttlsMissing: missingStarttls,
    connectMs,
    loginMs: attempted ? Math.max(0, total - connectMs) : undefined,
  };

  return {
    client,
    info,
    close: async () => {
      try {
        if (client.usable) await client.logout();
      } catch {
        // fall through to close()
      }
      client.close();
    },
  };
}

function ageSeconds({ date }: { date: Date | string | undefined }): number | undefined {
  if (date === undefined) return undefined;
  const time = new Date(date).getTime();
  return Number.isNaN(time) ? undefined : Math.max(0, Math.round((Date.now() - time) / 1000));
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Messages per FETCH: keeps the command line within what servers accept. */
const FETCH_CHUNK_SIZE = 500;

/** Read a mailbox's counts and (optionally) the messages matching a filter. */
export async function readMailbox({
  client,
  path,
  filter,
}: {
  client: ImapFlow;
  path: string;
  filter: ImapMailboxFilter | undefined;
}): Promise<ImapMailboxOutcome> {
  const empty: ImapMailboxOutcome = {
    mailboxExists: false,
    messages: undefined,
    unseen: undefined,
    uidNext: undefined,
    matchingCount: undefined,
    newestMatchAgeSeconds: undefined,
  };
  let lock: Awaited<ReturnType<ImapFlow["getMailboxLock"]>>;
  try {
    lock = await client.getMailboxLock(path, { readOnly: true });
  } catch (error) {
    const facts = factsOf({ error });
    // NO / BAD from the server is its answer (no such mailbox); anything else
    // (a closed connection, a timeout) is a transport failure.
    if (facts.responseStatus === "NO" || facts.responseStatus === "BAD") return empty;
    throw error;
  }
  try {
    const mailbox = client.mailbox;
    if (!mailbox) return empty;
    const outcome: ImapMailboxOutcome = {
      ...empty,
      mailboxExists: true,
      messages: mailbox.exists,
      uidNext: mailbox.uidNext,
    };
    const status = await client
      .status(path, { unseen: true })
      .catch(() => false as const);
    if (status && status.unseen !== undefined) outcome.unseen = status.unseen;
    if (filter === undefined) return outcome;
    const since =
      filter.maxAgeMinutes === undefined
        ? undefined
        : new Date(Date.now() - filter.maxAgeMinutes * 60_000);
    const uids = await client.search(
      {
        ...(filter.from === undefined ? {} : { from: filter.from }),
        ...(filter.subject === undefined ? {} : { subject: filter.subject }),
        ...(filter.unseenOnly ? { seen: false } : {}),
        // SINCE compares the date the server stored, in ITS time zone, so one
        // day more is asked for. The exact limit is applied below.
        ...(since === undefined ? {} : { since: new Date(since.getTime() - DAY_MS) }),
      },
      { uid: true },
    );
    // `false` is the server refusing the search. That is not "no matches": the
    // count stays unknown, so a rule on it fails and every other rule stands.
    if (!Array.isArray(uids)) return { ...outcome, searchRefused: true };
    const newestFirst = uids.toSorted((a, b) => b - a);
    // Only an age limit needs the arrival time of every match. Otherwise the
    // latest messages are enough to find the newest one.
    const inspected =
      since === undefined ? newestFirst.slice(0, FETCH_CHUNK_SIZE) : newestFirst;
    let newest: Date | undefined;
    let tooOld = 0;
    for (let index = 0; index < inspected.length; index += FETCH_CHUNK_SIZE) {
      for await (const message of client.fetch(
        inspected.slice(index, index + FETCH_CHUNK_SIZE).join(","),
        { internalDate: true },
        { uid: true },
      )) {
        const arrived = message.internalDate ? new Date(message.internalDate) : undefined;
        if (arrived === undefined) continue;
        if (since !== undefined && arrived < since) tooOld += 1;
        else if (newest === undefined || arrived > newest) newest = arrived;
      }
    }
    outcome.matchingCount = newestFirst.length - tooOld;
    outcome.newestMatchAgeSeconds = ageSeconds({ date: newest });
    return outcome;
  } finally {
    lock.release();
  }
}
