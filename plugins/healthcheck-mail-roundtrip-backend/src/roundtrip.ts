import { extractErrorMessage } from "@checkstack/common";
import net from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import type { MailRoundTripOutcome, MailRoundTripRequest } from "./transport-client";

export type MailSecurity = "none" | "starttls" | "tls";

export interface SmtpSide {
  ip: string;
  host: string;
  port: number;
  security: MailSecurity;
  username: string | undefined;
  password: string | undefined;
  from: string;
  to: string;
}

export interface ImapSide {
  ip: string;
  host: string;
  port: number;
  security: MailSecurity;
  username: string;
  password: string;
  mailbox: string;
}

export interface Trust {
  rejectUnauthorized: boolean;
  ca: string[] | undefined;
  allowInsecureAuth: boolean;
  timeoutMs: number;
}

/** What one run may take, so nothing of it goes on once the run is over. */
export interface RunBudget {
  /** `performance.now()` at which the check timeout ends the run. */
  endsAt: number;
  /** Aborted when the executor gave up on the run. */
  signal?: AbortSignal | undefined;
}

/** Room to report that the wait was cut short, before the run itself ends. */
const REPORT_MARGIN_MS = 500;
/** A server that cannot be reached must not use up the whole delivery wait. */
const MAX_CONNECT_MS = 30_000;
const ABORTED = "Mail round trip aborted (run timed out)";

const ms = (since: number) => Math.max(0, Math.round(performance.now() - since));

function codeOf({ error }: { error: unknown }): { code: string | undefined; responseCode: number | undefined } {
  const record = (typeof error === "object" && error !== null ? error : {}) as Record<string, unknown>;
  return {
    code: typeof record.code === "string" ? record.code : undefined,
    responseCode: typeof record.responseCode === "number" ? record.responseCode : undefined,
  };
}

/** Server answers (auth refused, recipient refused) versus failures to talk at all. */
function isServerAnswer({ error }: { error: unknown }): boolean {
  const { code, responseCode } = codeOf({ error });
  return responseCode !== undefined || code === "EAUTH" || code === "EENVELOPE" || code === "EMESSAGE";
}

async function send({
  smtp,
  trust,
  subject,
  signal,
}: {
  smtp: SmtpSide;
  trust: Trust;
  subject: string;
  signal: AbortSignal | undefined;
}): Promise<{ accepted: boolean; code: number | undefined; message: string | undefined; sendMs: number }> {
  const hasCredentials = smtp.username !== undefined && smtp.password !== undefined;
  const encrypted = smtp.security !== "none";
  const started = performance.now();
  // The transporter cannot stop a send that is under way; closing its socket does.
  const socket = new net.Socket();
  const onAbort = () => socket.destroy(new Error(ABORTED));
  signal?.addEventListener("abort", onAbort, { once: true });
  const transporter = nodemailer.createTransport({
    socket,
    host: smtp.ip,
    port: smtp.port,
    secure: smtp.security === "tls",
    requireTLS: smtp.security === "starttls",
    ignoreTLS: smtp.security === "none",
    connectionTimeout: Math.min(trust.timeoutMs, MAX_CONNECT_MS),
    greetingTimeout: trust.timeoutMs,
    socketTimeout: trust.timeoutMs,
    tls: {
      ...(net.isIP(smtp.host) === 0 ? { servername: smtp.host } : {}),
      rejectUnauthorized: trust.rejectUnauthorized,
      ...(trust.ca ? { ca: trust.ca } : {}),
    },
    ...(hasCredentials && (encrypted || trust.allowInsecureAuth)
      ? { auth: { user: smtp.username as string, pass: smtp.password as string } }
      : {}),
    logger: false,
  });
  try {
    const info = await transporter.sendMail({
      from: smtp.from,
      to: smtp.to,
      subject,
      text: "Checkstack mail round trip probe. Safe to delete.",
      headers: { "X-Checkstack-Probe": "1" },
    });
    return {
      accepted: info.rejected.length === 0,
      code: undefined,
      message: info.response,
      sendMs: ms(started),
    };
  } catch (error) {
    if (!isServerAnswer({ error })) throw error;
    const { responseCode } = codeOf({ error });
    return {
      accepted: false,
      code: responseCode,
      message: extractErrorMessage(error),
      sendMs: ms(started),
    };
  } finally {
    signal?.removeEventListener("abort", onAbort);
    transporter.close();
  }
}

/** Send a probe mail, then poll the mailbox for it. */
export async function runRoundTrip({
  smtp,
  imap,
  trust,
  budget,
  request,
}: {
  smtp: SmtpSide;
  imap: ImapSide;
  trust: Trust;
  budget: RunBudget;
  request: MailRoundTripRequest;
}): Promise<MailRoundTripOutcome> {
  const { signal } = budget;
  const stopIfAborted = () => {
    if (signal?.aborted) throw new Error(ABORTED);
  };
  stopIfAborted();
  const started = performance.now();
  const sent = await send({ smtp, trust, subject: request.subject, signal });
  stopIfAborted();
  const base: MailRoundTripOutcome = {
    accepted: sent.accepted,
    smtpCode: sent.code,
    smtpMessage: sent.message,
    receiveLoginOk: false,
    delivered: false,
    sendMs: sent.sendMs,
    deliveryMs: undefined,
  };
  if (!sent.accepted) return base;

  const imapEncrypted = imap.security !== "none";
  if (!imapEncrypted && !trust.allowInsecureAuth) {
    return base;
  }
  const sni = net.isIP(imap.host) === 0 ? imap.host : undefined;
  const client = new ImapFlow({
    host: imap.ip,
    port: imap.port,
    secure: imap.security === "tls",
    doSTARTTLS: imap.security === "starttls" ? true : false,
    ...(sni === undefined ? {} : { servername: sni }),
    tls: {
      rejectUnauthorized: trust.rejectUnauthorized,
      ...(trust.ca ? { ca: trust.ca } : {}),
    },
    auth: { user: imap.username, pass: imap.password },
    logger: false,
    connectionTimeout: Math.min(trust.timeoutMs, MAX_CONNECT_MS),
    greetingTimeout: trust.timeoutMs,
    socketTimeout: Math.max(trust.timeoutMs, request.maxWaitMs + 5000),
    disableAutoIdle: true,
  });
  client.on("error", () => {});
  const onAbort = () => client.close();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    try {
      await client.connect();
    } catch (error) {
      if ((error as { authenticationFailed?: unknown }).authenticationFailed === true) {
        return base;
      }
      throw error;
    }
    base.receiveLoginOk = true;
    const lock = await client.getMailboxLock(imap.mailbox);
    try {
      const waitEndsAt = started + request.maxWaitMs;
      const deadline = Math.min(waitEndsAt, budget.endsAt - REPORT_MARGIN_MS);
      for (;;) {
        await client.noop();
        const found = await client.search({ subject: request.subject }, { uid: true });
        if (Array.isArray(found) && found.length > 0) {
          base.delivered = true;
          base.deliveryMs = ms(started);
          if (request.deleteProbe) {
            await client.messageDelete(found.join(","), { uid: true });
          }
          return base;
        }
        if (performance.now() + request.pollIntervalMs > deadline) {
          if (deadline === waitEndsAt) return base;
          // Not the answer the item asks for: the mail may still arrive in time.
          throw new Error(
            `The check timeout ended the wait for the mail before the configured ${request.maxWaitMs / 1000} s were over. ` +
              "Raise the check timeout above the delivery wait.",
          );
        }
        await sleep(request.pollIntervalMs, undefined, { signal });
      }
    } finally {
      lock.release();
    }
  } finally {
    signal?.removeEventListener("abort", onAbort);
    try {
      if (client.usable) await client.logout();
    } catch {
      // closed below
    }
    client.close();
  }
}
