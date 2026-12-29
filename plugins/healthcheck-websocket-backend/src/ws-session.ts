import net from "node:net";
import tls, { type TLSSocket } from "node:tls";
import WebSocket from "ws";
import { describeTlsPeer } from "@checkstack/net-probe-utils";
import type {
  WebSocketCloseOutcome,
  WebSocketMessageOutcome,
  WebSocketSessionInfo,
} from "./transport-client";

export interface WsConnectOptions {
  url: URL;
  protocols: string[];
  headers: Record<string, string>;
  /** The guard-validated address a direct connection is pinned to. */
  pinnedIp: string | undefined;
  pinnedFamily: 4 | 6 | undefined;
  /** An egress proxy that applies to this URL; the proxy is then the egress boundary. */
  proxy: string | undefined;
  rejectUnauthorized: boolean;
  ca: string[] | undefined;
  timeoutMs: number;
  /** Largest message kept, in bytes. */
  maxMessageBytes: number;
}

export interface WsSession {
  info: WebSocketSessionInfo;
  message(args: { send: string | undefined; waitMs: number }): Promise<WebSocketMessageOutcome>;
  closeGracefully(args: { waitMs: number }): Promise<WebSocketCloseOutcome>;
  dispose(): void;
}

interface Received {
  text: string;
  bytes: number;
  at: number;
  /** A message item has already returned this message. */
  taken: boolean;
}

/** The two WebSocket implementations (`ws` direct, Bun's for a proxy) behind one handle. */
interface RawSocket {
  send(data: string): void;
  close(code: number): void;
  terminate(): void;
}

const ms = (since: number) => Math.max(0, Math.round(performance.now() - since));

/**
 * Open a WebSocket. A handshake the server refuses (401, 403, 404, ...) is its
 * answer and comes back in `info.upgradeStatus`; a refused connection, a
 * timeout or an untrusted certificate throws.
 *
 * Direct connections use `ws` with a `lookup` that returns the guard-validated
 * address, so the connect cannot be redirected by a second DNS answer (no DNS
 * rebind gap). Through a proxy, Bun's own WebSocket is used (`ws` has no proxy
 * support without an agent dependency): the proxy is then the egress boundary
 * and resolves the target itself, exactly as for the HTTP check.
 */
export async function openWebSocket({
  options,
}: {
  options: WsConnectOptions;
}): Promise<WsSession> {
  const messages: Received[] = [];
  const waiters = new Set<() => void>();
  let closed: { code: number; reason: string; at: number } | undefined;
  let socket: RawSocket | undefined;
  let upgradeStatus: number | undefined;
  let subprotocol: string | undefined;
  let tlsSocket: TLSSocket | undefined;
  const wake = () => {
    for (const waiter of waiters) waiter();
  };
  const record = ({ text, bytes }: { text: string; bytes: number }) => {
    messages.push({
      text: text.slice(0, options.maxMessageBytes),
      bytes,
      at: performance.now(),
      taken: false,
    });
    wake();
  };
  const onClose = ({ code, reason }: { code: number; reason: string }) => {
    closed ??= { code, reason, at: performance.now() };
    wake();
  };

  const started = performance.now();
  const opened = await new Promise<boolean>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket?.terminate();
      reject(new Error(`WebSocket handshake timed out after ${options.timeoutMs}ms`));
    }, options.timeoutMs);
    const settle = (fn: () => void) => {
      clearTimeout(timer);
      fn();
    };
    if (options.proxy !== undefined) {
      // Bun's WebSocket accepts an options object (headers, proxy, tls) that the
      // DOM typings do not describe.
      const NativeWebSocket = globalThis.WebSocket as unknown as new (
        url: string,
        init: Record<string, unknown>,
      ) => globalThis.WebSocket;
      const native = new NativeWebSocket(options.url.href, {
        protocols: options.protocols,
        headers: options.headers,
        proxy: options.proxy,
        tls: {
          rejectUnauthorized: options.rejectUnauthorized,
          ...(options.ca ? { ca: options.ca } : {}),
        },
      });
      native.binaryType = "arraybuffer";
      socket = {
        send: (data) => native.send(data),
        close: (code) => native.close(code),
        terminate: () => native.close(),
      };
      native.addEventListener("open", () => {
        upgradeStatus = 101;
        subprotocol = native.protocol || undefined;
        settle(() => resolve(true));
      });
      native.addEventListener("message", (event) => {
        const data: unknown = event.data;
        if (typeof data === "string") {
          record({ text: data, bytes: Buffer.byteLength(data) });
        } else if (data instanceof ArrayBuffer) {
          record({ text: `[binary ${data.byteLength} bytes]`, bytes: data.byteLength });
        }
      });
      native.addEventListener("close", (event) =>
        onClose({ code: event.code, reason: event.reason }),
      );
      native.addEventListener("error", () =>
        settle(() => reject(new Error("WebSocket connection failed (through the egress proxy)"))),
      );
      return;
    }

    const lookup = options.pinnedIp
      ? (
          _host: string,
          lookupOptions: { all?: boolean } | number | undefined,
          callback: (...args: unknown[]) => void,
        ) => {
          const address = options.pinnedIp as string;
          const family = options.pinnedFamily ?? 4;
          if (typeof lookupOptions === "object" && lookupOptions?.all) {
            callback(null, [{ address, family }]);
          } else {
            callback(null, address, family);
          }
        }
      : undefined;
    const ws = new WebSocket(options.url.href, options.protocols, {
      headers: options.headers,
      handshakeTimeout: options.timeoutMs,
      followRedirects: false,
      rejectUnauthorized: options.rejectUnauthorized,
      ...(options.ca ? { ca: options.ca } : {}),
      ...(lookup ? { lookup: lookup as never } : {}),
    });
    socket = {
      send: (data) => ws.send(data),
      close: (code) => ws.close(code),
      terminate: () => ws.terminate(),
    };
    ws.on("open", () => {
      upgradeStatus = 101;
      subprotocol = ws.protocol || undefined;
      settle(() => resolve(true));
    });
    ws.on("unexpected-response", (request, response) => {
      // The server answered the upgrade with a normal HTTP response: its answer.
      upgradeStatus = response.statusCode;
      request.destroy();
      response.destroy();
      settle(() => resolve(false));
    });
    ws.on("message", (data, isBinary) => {
      const bytes = Array.isArray(data)
        ? data.reduce((sum, part) => sum + part.length, 0)
        : data instanceof ArrayBuffer
          ? data.byteLength
          : data.length;
      record({ text: isBinary ? `[binary ${bytes} bytes]` : data.toString(), bytes });
    });
    ws.on("close", (code, reason) => onClose({ code, reason: reason.toString() }));
    ws.on("error", (error) => settle(() => reject(error)));
  }).catch((error: unknown) => {
    socket?.terminate();
    throw error;
  });

  const connectMs = ms(started);
  // Under Bun the `ws` socket does not expose its TLS state, so the certificate
  // is read with one extra handshake to the same pinned address. Through a
  // proxy the certificate is not reachable at all.
  if (options.url.protocol === "wss:" && options.proxy === undefined) {
    tlsSocket = await probeTlsPeer({ options });
  }
  const info: WebSocketSessionInfo = {
    connected: opened,
    upgradeStatus,
    subprotocol,
    secure: options.url.protocol === "wss:",
    tls:
      tlsSocket && tlsSocket.getPeerCertificate().valid_to
        ? describeTlsPeer({ socket: tlsSocket })
        : undefined,
    viaProxy: options.proxy !== undefined,
    connectMs,
  };
  const openedAt = started + connectMs;

  const waitUntil = async ({
    ready,
    waitMs,
  }: {
    ready: () => boolean;
    waitMs: number;
  }): Promise<boolean> => {
    if (ready() || closed) return ready();
    return new Promise<boolean>((resolve) => {
      const done = (value: boolean) => {
        clearTimeout(timer);
        waiters.delete(check);
        resolve(value);
      };
      const check = () => {
        if (ready() || closed) done(ready());
      };
      const timer = setTimeout(() => done(ready()), waitMs);
      waiters.add(check);
    });
  };

  return {
    info,
    async message({ send, waitMs }) {
      if (!opened) {
        return { received: false, message: undefined, messageBytes: undefined, firstMessageMs: undefined, closeCode: undefined };
      }
      // With a message to send, only a reply AFTER the send counts; without
      // one, the first message no earlier item has taken (a greeting the server
      // sent on connect). A message skipped by a sending item stays available.
      const from = send === undefined ? 0 : messages.length;
      const next = () => messages.find((entry, index) => index >= from && !entry.taken);
      const origin = send === undefined ? openedAt : performance.now();
      if (send !== undefined) socket?.send(send);
      await waitUntil({ ready: () => next() !== undefined, waitMs });
      const first = next();
      if (first) first.taken = true;
      return {
        received: first !== undefined,
        message: first?.text,
        messageBytes: first?.bytes,
        firstMessageMs: first ? Math.max(0, Math.round(first.at - origin)) : undefined,
        closeCode: first === undefined ? closed?.code : undefined,
      };
    },
    async closeGracefully({ waitMs }) {
      if (!opened) {
        return { closed: false, closeCode: undefined, closeReason: undefined, closeMs: undefined, closedByServer: false };
      }
      const alreadyClosed = closed !== undefined;
      const origin = performance.now();
      if (!alreadyClosed) socket?.close(1000);
      await waitUntil({ ready: () => closed !== undefined, waitMs });
      return {
        closed: closed !== undefined,
        closeCode: closed?.code,
        closeReason: closed?.reason || undefined,
        closeMs: closed ? Math.max(0, Math.round(closed.at - origin)) : undefined,
        closedByServer: alreadyClosed,
      };
    },
    dispose() {
      tlsSocket?.destroy();
      socket?.terminate();
    },
  };
}

const NO_PEER: undefined = undefined;

/** One extra handshake (never verified, only described) to read the certificate. */
async function probeTlsPeer({
  options,
}: {
  options: WsConnectOptions;
}): Promise<TLSSocket | undefined> {
  const port = options.url.port === "" ? 443 : Number(options.url.port);
  const host = options.pinnedIp ?? options.url.hostname.replaceAll(/^\[|\]$/g, "");
  const literal = net.isIP(options.url.hostname.replaceAll(/^\[|\]$/g, "")) !== 0;
  return new Promise<TLSSocket | undefined>((resolve) => {
    const probe = tls.connect({
      host,
      port,
      ...(literal ? {} : { servername: options.url.hostname }),
      // Verification is only reported (`authorized`); the real connection above
      // already enforced the configured policy.
      rejectUnauthorized: false,
      ...(options.ca ? { ca: options.ca } : {}),
    });
    const timer = setTimeout(() => {
      probe.destroy();
      resolve(NO_PEER);
    }, Math.min(options.timeoutMs, 5000));
    probe.once("secureConnect", () => {
      clearTimeout(timer);
      resolve(probe);
    });
    // `on`, not `once`: the socket stays open for the certificate, and a later
    // error without a listener would end the process.
    probe.on("error", () => {
      clearTimeout(timer);
      resolve(NO_PEER);
    });
  });
}

export function isIpLiteral({ host }: { host: string }): boolean {
  return net.isIP(host.replaceAll(/^\[|\]$/g, "")) !== 0;
}
