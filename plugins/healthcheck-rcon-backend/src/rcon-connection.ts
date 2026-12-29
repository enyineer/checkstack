import { extractErrorMessage } from "@checkstack/common";
import type { Socket } from "node:net";
import { connectGuardedTcp } from "@checkstack/net-probe-utils";

/**
 * Source RCON (https://developer.valvesoftware.com/wiki/Source_RCON_Protocol):
 * int32le size, int32le id, int32le type, body, NUL, NUL. `size` counts
 * everything after itself.
 */
const TYPE_AUTH = 3;
const TYPE_AUTH_RESPONSE = 2;
const TYPE_EXEC = 2;
const TYPE_RESPONSE = 0;

const SIZE_BYTES = 4;
/** Id and type. The two closing NULs are optional: some servers send one. */
const MIN_PACKET_SIZE = 8;
/**
 * The protocol splits responses at 4 KB, but some games answer in one larger
 * packet. Past this the peer does not speak RCON (or tries to fill the memory).
 */
const MAX_PACKET_SIZE = 1024 * 1024;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
/** A server splits a long response at about 4 KB: a packet this large may have a successor. */
const SPLIT_PACKET_SIZE = 3700;
/** How long a server that ignores the end marker may pause inside a split response. */
const SPLIT_QUIET_MS = 1000;

interface RconPacket {
  id: number;
  type: number;
  size: number;
  body: Buffer;
}

function encodePacket({
  id,
  type,
  body,
}: {
  id: number;
  type: number;
  body: string;
}): Buffer {
  const payload = Buffer.from(body, "utf8");
  const packet = Buffer.alloc(SIZE_BYTES + MIN_PACKET_SIZE + payload.length + 2);
  packet.writeInt32LE(packet.length - SIZE_BYTES, 0);
  packet.writeInt32LE(id, 4);
  packet.writeInt32LE(type, 8);
  payload.copy(packet, 12);
  return packet;
}

/** Splits the byte stream into packets, however TCP cut it. Throws on bytes that are not RCON. */
class PacketDecoder {
  private chunks: Buffer[] = [];
  private held = 0;
  /** Bytes the packet at the front needs, so a long packet is joined only once. */
  private needed = SIZE_BYTES;

  push(chunk: Buffer): RconPacket[] {
    this.chunks.push(chunk);
    this.held += chunk.length;
    const packets: RconPacket[] = [];
    if (this.held < this.needed) return packets;
    let buffer = Buffer.concat(this.chunks, this.held);
    this.needed = SIZE_BYTES;
    while (buffer.length >= SIZE_BYTES) {
      const size = buffer.readInt32LE(0);
      if (size < MIN_PACKET_SIZE || size > MAX_PACKET_SIZE) {
        throw new Error("The server sent data that is not RCON");
      }
      const end = SIZE_BYTES + size;
      if (buffer.length < end) {
        this.needed = end;
        break;
      }
      let bodyEnd = end;
      while (bodyEnd > 12 && bodyEnd > end - 2 && buffer[bodyEnd - 1] === 0) bodyEnd--;
      packets.push({
        id: buffer.readInt32LE(4),
        type: buffer.readInt32LE(8),
        size,
        body: buffer.subarray(12, bodyEnd),
      });
      buffer = buffer.subarray(end);
    }
    this.chunks = [buffer];
    this.held = buffer.length;
    return packets;
  }
}

interface Pending {
  onPacket: (packet: RconPacket) => void;
  reject: (error: Error) => void;
}

/**
 * One RCON connection that carries ONE exchange at a time (the strategy queues
 * its commands). Packets are matched by id, so two replies in one TCP segment,
 * or one reply cut into several, both arrive whole.
 */
class RconSocket {
  private readonly socket: Socket;
  private readonly decoder = new PacketDecoder();
  private pending: Pending | undefined;
  private failure: Error | undefined;
  private lastId = 0;

  private readonly quietMs: number;

  constructor({
    socket,
    timeoutMs,
  }: {
    socket: Socket;
    timeoutMs: number;
  }) {
    this.socket = socket;
    // Must end well before the command itself times out.
    this.quietMs = Math.min(SPLIT_QUIET_MS, timeoutMs / 2);
    // Everything below runs in a socket callback, outside any promise: an error
    // has to fail the command that waits, never escape.
    socket.on("data", (chunk: Buffer) => {
      if (this.failure) return;
      try {
        for (const packet of this.decoder.push(chunk)) this.pending?.onPacket(packet);
      } catch (error) {
        this.close(new Error(extractErrorMessage(error)));
      }
    });
    socket.on("error", (error) => this.close(error));
    socket.on("close", () => this.close(new Error("Connection closed by the server")));
  }

  close(reason: Error): void {
    this.failure ??= reason;
    this.socket.destroy();
    this.pending?.reject(this.failure);
  }

  private nextId(): number {
    this.lastId += 1;
    return this.lastId;
  }

  private exchange<T>(
    start: (args: {
      send: (packet: { id: number; type: number; body: string }) => void;
      resolve: (value: T) => void;
      reject: (error: Error) => void;
    }) => (packet: RconPacket) => void,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (this.failure) {
        reject(this.failure);
        return;
      }
      const fail = (error: Error) => {
        this.pending = undefined;
        reject(error);
      };
      const onPacket = start({
        send: (packet) => this.socket.write(encodePacket(packet)),
        resolve: (value) => {
          this.pending = undefined;
          resolve(value);
        },
        reject: fail,
      });
      this.pending = { onPacket, reject: fail };
    });
  }

  authenticate({ password }: { password: string }): Promise<void> {
    return this.exchange<void>(({ send, resolve, reject }) => {
      const id = this.nextId();
      send({ id, type: TYPE_AUTH, body: password });
      return (packet) => {
        // An empty response packet may come first; only the auth response counts.
        if (packet.type !== TYPE_AUTH_RESPONSE) return;
        if (packet.id === id) resolve();
        else reject(new Error("The server refused the RCON password"));
      };
    });
  }

  async command(command: string): Promise<string> {
    let quietTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await this.exchange<string>(({ send, resolve, reject }) => {
        const id = this.nextId();
        const parts: Buffer[] = [];
        let received = 0;
        let endMarkerId: number | undefined;
        const finish = () => resolve(Buffer.concat(parts, received).toString("utf8"));
        send({ id, type: TYPE_EXEC, body: command });
        return (packet) => {
          if (packet.id === endMarkerId) {
            finish();
            return;
          }
          if (packet.id !== id) return;
          clearTimeout(quietTimer);
          parts.push(packet.body);
          received += packet.body.length;
          if (received > MAX_RESPONSE_BYTES) {
            const error = new Error("The server sent a response that is too long");
            reject(error);
            this.close(error);
            return;
          }
          if (packet.size < SPLIT_PACKET_SIZE) {
            finish();
            return;
          }
          // More may follow. Most servers answer an empty packet after the last
          // part, which marks the end; the pause ends it for those that do not.
          if (endMarkerId === undefined) {
            endMarkerId = this.nextId();
            send({ id: endMarkerId, type: TYPE_RESPONSE, body: "" });
          }
          quietTimer = setTimeout(finish, this.quietMs);
        };
      });
    } finally {
      clearTimeout(quietTimer);
    }
  }
}

export interface OpenRconArgs {
  host: string;
  port: number;
  password: string;
  /** Bounds the connect and the login, each. */
  timeout: number;
  /** Aborted when the run is over: closes the connection, also during the login. */
  signal?: AbortSignal;
}

/** Connect and sign in. Rejects (and closes the socket) when either fails. */
export async function openRconConnection({
  host,
  port,
  password,
  timeout,
  signal,
}: OpenRconArgs): Promise<{
  command(cmd: string): Promise<string>;
  disconnect(): void;
}> {
  const { socket } = await connectGuardedTcp({ host, port, timeoutMs: timeout });
  const connection = new RconSocket({ socket, timeoutMs: timeout });
  const onAbort = () => connection.close(new Error("RCON connection aborted (run timed out)"));
  if (signal?.aborted) onAbort();
  signal?.addEventListener("abort", onAbort, { once: true });
  const disconnect = () => {
    signal?.removeEventListener("abort", onAbort);
    connection.close(new Error("RCON connection closed"));
  };
  const loginTimer = setTimeout(
    () => connection.close(new Error(`RCON login timed out after ${timeout}ms`)),
    timeout,
  );
  try {
    await connection.authenticate({ password });
  } catch (error) {
    disconnect();
    throw error;
  } finally {
    clearTimeout(loginTimer);
  }
  return { command: (cmd) => connection.command(cmd), disconnect };
}
