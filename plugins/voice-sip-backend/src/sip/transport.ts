import { extractErrorMessage } from "@checkstack/common";
/**
 * SIP transports towards one trunk: UDP (datagram per message) and TCP
 * (Content-Length framed stream). Both deliver parsed messages to a callback.
 */
import { createSocket } from "node:dgram";
import { lookup } from "node:dns/promises";
import { connect, type Socket as TcpSocket } from "node:net";
import {
  extractStreamMessages,
  parseSipMessage,
  serializeSipMessage,
  type SipMessage,
} from "./message";

export type SipTransportKind = "udp" | "tcp";

export interface SipTransport {
  readonly kind: SipTransportKind;
  /** Local port the socket is bound to (UDP) or connected from (TCP). */
  readonly localPort: number;
  /** Resolved address of the trunk. */
  readonly remoteAddress: string;
  send({ message }: { message: SipMessage }): Promise<void>;
  close(): void;
}

export interface OpenTransportArgs {
  kind: SipTransportKind;
  host: string;
  port: number;
  /** Local UDP port to bind; 0 picks an ephemeral port. */
  localPort?: number;
  bindAddress?: string;
  connectTimeoutMs?: number;
  onMessage: (args: { message: SipMessage }) => void;
  /** Called when a TCP connection drops unexpectedly. */
  onClose?: (args: { reason: string }) => void;
}

export async function openTransport(
  args: OpenTransportArgs,
): Promise<SipTransport> {
  const resolved = await lookup(args.host).catch((error: unknown) => {
    throw new Error(
      `Cannot resolve SIP trunk host "${args.host}": ${extractErrorMessage(error)}`,
    );
  });
  return args.kind === "udp"
    ? openUdp({ ...args, address: resolved.address, family: resolved.family })
    : openTcp({ ...args, address: resolved.address });
}

async function openUdp({
  address,
  family,
  port,
  localPort = 0,
  bindAddress,
  onMessage,
}: OpenTransportArgs & {
  address: string;
  family: number;
}): Promise<SipTransport> {
  const socket = createSocket(family === 6 ? "udp6" : "udp4");
  socket.on("message", (data) => {
    const text = data.toString("utf8");
    // Single CRLF / double CRLF datagrams are keep-alives (RFC 5626).
    if (text.trim().length === 0) return;
    try {
      onMessage({ message: parseSipMessage({ text }) });
    } catch {
      // Malformed datagram: drop silently, UDP gives no way to answer it.
    }
  });
  socket.on("error", () => {});
  await new Promise<void>((resolve, reject) => {
    const fail = (error: Error) => reject(error);
    socket.once("error", fail);
    socket.bind(
      localPort,
      bindAddress ?? (family === 6 ? "::" : "0.0.0.0"),
      () => {
        socket.off("error", fail);
        resolve();
      },
    );
  }).catch((error: unknown) => {
    socket.close();
    throw new Error(
      `Cannot bind SIP UDP port ${localPort}: ${extractErrorMessage(error)}`,
    );
  });
  return {
    kind: "udp",
    localPort: socket.address().port,
    remoteAddress: address,
    send: ({ message }) =>
      new Promise<void>((resolve, reject) => {
        socket.send(serializeSipMessage({ message }), port, address, (error) =>
          error ? reject(error) : resolve(),
        );
      }),
    close: () => {
      try {
        socket.close();
      } catch {
        // already closed
      }
    },
  };
}

async function openTcp({
  address,
  port,
  connectTimeoutMs = 5000,
  onMessage,
  onClose,
}: OpenTransportArgs & { address: string }): Promise<SipTransport> {
  const socket: TcpSocket = await new Promise<TcpSocket>((resolve, reject) => {
    const candidate = connect({ host: address, port });
    const timer = setTimeout(() => {
      candidate.destroy();
      reject(new Error(`SIP TCP connect to ${address}:${port} timed out`));
    }, connectTimeoutMs);
    candidate.once("connect", () => {
      clearTimeout(timer);
      resolve(candidate);
    });
    candidate.once("error", (error) => {
      clearTimeout(timer);
      reject(
        new Error(
          `SIP TCP connect to ${address}:${port} failed: ${error.message}`,
        ),
      );
    });
  });
  socket.setNoDelay(true);
  let buffer: Buffer = Buffer.alloc(0);
  let closedByUs = false;
  socket.on("data", (chunk: Buffer) => {
    const { messages, rest } = extractStreamMessages({
      buffer: Buffer.concat([buffer, chunk]),
    });
    buffer = Buffer.from(rest);
    for (const message of messages) {
      try {
        onMessage({ message });
      } catch {
        // A message that cannot be handled: drop it like a UDP one, so that it
        // affects neither the messages after it nor other calls.
      }
    }
  });
  socket.on("error", () => {});
  socket.on("close", () => {
    if (!closedByUs)
      onClose?.({ reason: "SIP TCP connection closed by the trunk" });
  });
  return {
    kind: "tcp",
    localPort: socket.localPort ?? 0,
    remoteAddress: address,
    send: ({ message }) =>
      new Promise<void>((resolve, reject) => {
        socket.write(serializeSipMessage({ message }), (error) =>
          error ? reject(error) : resolve(),
        );
      }),
    close: () => {
      closedByUs = true;
      socket.destroy();
    },
  };
}
