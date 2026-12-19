import net from "node:net";

/**
 * In-process Source RCON server (the protocol Minecraft, Rust, Valheim, ... speak).
 * Packet: int32le size, int32le id, int32le type, body (ascii, NUL), empty string (NUL).
 * Types: 3 = auth, 2 = auth response / exec command, 0 = response value.
 */
export interface TestRconServer {
  host: string;
  port: number;
  /** Commands received after a successful auth, in order. */
  commands: string[];
  stop(): Promise<void>;
}

export type RconCommandHandler = (command: string) => string | Promise<string>;

const TYPE_AUTH = 3;
const TYPE_AUTH_RESPONSE = 2;
const TYPE_EXEC = 2;
const TYPE_RESPONSE = 0;
/** Delay between the two auth packets so they arrive as separate TCP chunks. */
const AUTH_PACKET_GAP_MS = 10;

/** Build one RCON packet. Exposed for tests of clients and of this server. */
export function encodeRconPacket({
  id,
  type,
  body,
}: {
  id: number;
  type: number;
  body: string;
}): Buffer {
  const payload = Buffer.from(body, "ascii");
  const packet = Buffer.alloc(4 + 4 + 4 + payload.length + 2);
  packet.writeInt32LE(4 + 4 + payload.length + 2, 0);
  packet.writeInt32LE(id, 4);
  packet.writeInt32LE(type, 8);
  payload.copy(packet, 12);
  return packet;
}

interface DecodedPacket {
  id: number;
  type: number;
  body: string;
}

function* decodePackets({ buffer }: { buffer: { value: Buffer } }): Generator<DecodedPacket> {
  while (buffer.value.length >= 4) {
    const size = buffer.value.readInt32LE(0);
    if (buffer.value.length < 4 + size) return;
    const id = buffer.value.readInt32LE(4);
    const type = buffer.value.readInt32LE(8);
    const body = buffer.value.subarray(12, 4 + size - 2).toString("ascii");
    buffer.value = buffer.value.subarray(4 + size);
    yield { id, type, body };
  }
}

/**
 * Start the server on a free port. A wrong password is answered with id -1 as
 * the protocol requires. `handler` produces each command's response
 * (default: echoes `command`).
 */
export async function startTestRconServer({
  password = "it-rcon-pass",
  handler = (command) => `echo: ${command}`,
}: { password?: string; handler?: RconCommandHandler } = {}): Promise<TestRconServer> {
  const commands: string[] = [];
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    const buffer = { value: Buffer.alloc(0) };
    let authenticated = false;
    // Replies queue behind the delayed auth packet so ordering is preserved.
    let authGate: Promise<void> = Promise.resolve();
    socket.on("data", (chunk: Buffer) => {
      buffer.value = Buffer.concat([buffer.value, chunk]);
      for (const packet of decodePackets({ buffer })) {
        if (packet.type === TYPE_AUTH) {
          authenticated = packet.body === password;
          // Real servers send an empty response-value packet first, then the auth response.
          // Written as separate packets with a gap: on loopback back-to-back
          // writes coalesce into one chunk and clients that decode one packet
          // per data event (rcon-srcds) never see the auth reply.
          const authId = authenticated ? packet.id : -1;
          socket.write(encodeRconPacket({ id: packet.id, type: TYPE_RESPONSE, body: "" }));
          authGate = authGate.then(
            () =>
              new Promise<void>((resolve) => {
                setTimeout(() => {
                  if (!socket.destroyed) {
                    socket.write(
                      encodeRconPacket({ id: authId, type: TYPE_AUTH_RESPONSE, body: "" }),
                    );
                  }
                  resolve();
                }, AUTH_PACKET_GAP_MS);
              }),
          );
        } else if (packet.type === TYPE_EXEC && authenticated) {
          commands.push(packet.body);
          void Promise.all([Promise.resolve(handler(packet.body)), authGate]).then(([response]) => {
            if (socket.destroyed) return;
            socket.write(encodeRconPacket({ id: packet.id, type: TYPE_RESPONSE, body: response }));
          });
        }
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address !== "object") throw new Error("rcon server has no address");
  return {
    host: "127.0.0.1",
    port: address.port,
    commands,
    stop: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}
