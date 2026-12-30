import { extractErrorMessage } from "@checkstack/common";
import net from "node:net";
import tls, { type TLSSocket } from "node:tls";
import { Client, ResultCodeError, SizeLimitExceededError } from "ldapts";
import { describeTlsPeer } from "@checkstack/net-probe-utils";
import type {
  LdapBindOutcome,
  LdapSearchOutcome,
  LdapSearchRequest,
} from "./transport-client";

export interface LdapConnectOptions {
  /** The guard-validated address every connection is pinned to. */
  ip: string;
  host: string;
  port: number;
  security: "none" | "starttls" | "ldaps";
  bindDn: string | undefined;
  password: string | undefined;
  allowInsecureBind: boolean;
  rejectUnauthorized: boolean;
  ca: string[] | undefined;
  timeoutMs: number;
  /** Aborted when the run is given up. */
  signal?: AbortSignal;
}

export interface LdapSession {
  bind: LdapBindOutcome;
  search(request: { request: LdapSearchRequest }): Promise<LdapSearchOutcome>;
  close(): Promise<void>;
}

const ms = ({ since }: { since: number }) => Math.max(0, Math.round(performance.now() - since));

function messageOf({ error }: { error: unknown }): string {
  return extractErrorMessage(error);
}

function text(item: unknown): string {
  return Buffer.isBuffer(item) ? item.toString("base64") : String(item);
}

/**
 * `work`, unless it takes longer than `timeoutMs` or the run is aborted.
 * ldapts puts no limit on the TLS handshake that follows StartTLS.
 */
function withDeadline<T>({
  work,
  timeoutMs,
  signal,
  what,
}: {
  work: () => Promise<T>;
  timeoutMs: number;
  signal: AbortSignal | undefined;
  what: string;
}): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const giveUp = (reason: string) => {
      done();
      reject(new Error(`${what} ${reason}`));
    };
    const onAbort = () => giveUp("was aborted");
    const timer = setTimeout(
      () => giveUp(`timed out after ${timeoutMs} ms`),
      timeoutMs,
    );
    if (signal?.aborted) return onAbort();
    signal?.addEventListener("abort", onAbort, { once: true });
    work().then(
      (value) => {
        done();
        resolve(value);
      },
      (error: unknown) => {
        done();
        reject(error);
      },
    );
  });
}

/** Open, optionally secure and bind. Only transport problems throw. */
export async function openLdapSession({
  options,
}: {
  options: LdapConnectOptions;
}): Promise<LdapSession> {
  const tlsSockets: TLSSocket[] = [];
  const sockets: net.Socket[] = [];
  const sni = net.isIP(options.host) === 0 ? options.host : undefined;
  const trust = {
    rejectUnauthorized: options.rejectUnauthorized,
    ...(options.ca ? { ca: options.ca } : {}),
  };
  const scheme = options.security === "ldaps" ? "ldaps" : "ldap";
  const client = new Client({
    url: `${scheme}://${options.host.includes(":") ? `[${options.host}]` : options.host}:${options.port}`,
    timeout: options.timeoutMs,
    connectTimeout: options.timeoutMs,
    // Every connection goes to the address the egress guard validated.
    createConnection: ((port: number) => {
      const socket = net.connect({ host: options.ip, port });
      sockets.push(socket);
      return socket;
    }) as unknown as typeof net.connect,
    createSecureConnection: ((...args: unknown[]) => {
      const first = args[0];
      const upgrade = typeof first === "object" && first !== null;
      const secured = tls.connect({
        ...(upgrade ? (first as tls.ConnectionOptions) : { port: first as number }),
        host: options.ip,
        ...(sni === undefined ? {} : { servername: sni }),
        ...trust,
      });
      tlsSockets.push(secured);
      return secured;
    }) as unknown as typeof tls.connect,
  });

  const outcome: LdapBindOutcome = {
    attempted: false,
    skippedReason: undefined,
    bound: false,
    resultCode: undefined,
    message: undefined,
    bindMs: undefined,
    starttlsRefusedCode: undefined,
    secure: options.security === "ldaps",
    tls: undefined,
  };

  try {
    if (options.security === "starttls") {
      try {
        await withDeadline({
          work: () => client.startTLS({}),
          timeoutMs: options.timeoutMs,
          signal: options.signal,
          what: "StartTLS",
        });
        outcome.secure = true;
      } catch (error) {
        if (!(error instanceof ResultCodeError)) throw error;
        // The server answered "no" to StartTLS: its answer, not a failure.
        outcome.starttlsRefusedCode = error.code;
        outcome.message = error.message;
      }
    } else {
      // ldapts connects lazily. An anonymous bind (no credentials are sent)
      // opens the connection now, so a refused connection, a failed TLS
      // handshake and the certificate show up before anything else. A server
      // that refuses anonymous binds answers with a result code; ignore it.
      try {
        await client.bind("", "");
      } catch (error) {
        if (!(error instanceof ResultCodeError)) throw error;
      }
    }
    const lastTls = tlsSockets.at(-1);
    if (lastTls?.getPeerCertificate().valid_to) {
      outcome.tls = describeTlsPeer({ socket: lastTls });
    }

    const hasCredentials = options.bindDn !== undefined && options.password !== undefined;
    if (outcome.starttlsRefusedCode !== undefined) {
      outcome.skippedReason =
        "The server refused StartTLS, so the credentials were not sent";
    } else if (!hasCredentials) {
      outcome.skippedReason = "No bind DN and password are configured (anonymous session)";
    } else if (!outcome.secure && !options.allowInsecureBind) {
      outcome.skippedReason =
        "The connection is not encrypted, so the credentials were not sent";
    } else {
      outcome.attempted = true;
      const started = performance.now();
      try {
        await client.bind(options.bindDn as string, options.password as string);
        outcome.bound = true;
        outcome.resultCode = 0;
      } catch (error) {
        if (!(error instanceof ResultCodeError)) throw error;
        outcome.resultCode = error.code;
        outcome.message = error.message;
      }
      outcome.bindMs = ms({ since: started });
    }
  } catch (error) {
    // Unbind cannot close a connection that is stuck in a TLS handshake.
    void client.unbind().catch(() => {});
    for (const socket of [...tlsSockets, ...sockets]) socket.destroy();
    throw error;
  }

  return {
    bind: outcome,
    async search({ request }) {
      const started = performance.now();
      try {
        const result = await client.search(request.base, {
          scope: request.scope,
          filter: request.filter,
          attributes: request.attributes,
          sizeLimit: request.sizeLimit,
          timeLimit: Math.ceil(options.timeoutMs / 1000),
        });
        const reported = result.searchEntries.slice(0, request.reportEntries).map((entry) => {
          const picked: Record<string, string | string[]> = { dn: entry.dn };
          for (const [key, value] of Object.entries(entry)) {
            if (key === "dn") continue;
            picked[key] = Array.isArray(value) ? value.map((item) => text(item)) : text(value);
          }
          return picked;
        });
        const values = reported.flatMap((entry) =>
          Object.entries(entry)
            .filter(([key]) => key !== "dn")
            .flatMap(([, value]) => (Array.isArray(value) ? value : [value])),
        );
        return {
          resultCode: 0,
          message: undefined,
          resultCount: result.searchEntries.length,
          // The server stops at the limit and reports it without an error.
          sizeLimitExceeded: result.searchEntries.length >= request.sizeLimit,
          entriesJson: JSON.stringify(reported),
          values,
          searchMs: ms({ since: started }),
        };
      } catch (error) {
        if (!(error instanceof ResultCodeError)) throw error;
        // NoSuchObject, insufficientAccess, a bad filter, ... are the
        // server's answer to the search.
        return {
          resultCode: error.code,
          message: messageOf({ error }),
          resultCount: error instanceof SizeLimitExceededError ? request.sizeLimit : 0,
          sizeLimitExceeded: error instanceof SizeLimitExceededError,
          entriesJson: "[]",
          values: [],
          searchMs: ms({ since: started }),
        };
      }
    },
    close: async () => {
      await client.unbind().catch(() => {});
    },
  };
}
