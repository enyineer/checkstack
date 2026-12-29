import { afterEach, describe, expect, it } from "bun:test";
import net from "node:net";
import { openRconConnection } from "./rcon-connection";
import { RconHealthCheckStrategy } from "./strategy";

type Packet = { id: number; type: number; body: string };

/** Written out here, so the client is not tested against its own encoder. */
function encodeRconPacket({ id, type, body }: Packet): Buffer {
  const header = Buffer.alloc(12);
  header.writeInt32LE(8 + body.length + 2, 0);
  header.writeInt32LE(id, 4);
  header.writeInt32LE(type, 8);
  return Buffer.concat([header, Buffer.from(`${body}\0\0`)]);
}

const open = { value: 0 };
const cleanups: Array<() => void> = [];

/** A TCP server that hands every whole packet to `onPacket`; the reply bytes are the test's business. */
async function startServer({
  onConnect,
  onPacket,
}: {
  onConnect?: (socket: net.Socket) => void;
  onPacket?: (args: { packet: Packet; socket: net.Socket }) => void;
}): Promise<number> {
  open.value = 0;
  const server = net.createServer((socket) => {
    open.value += 1;
    socket.on("close", () => (open.value -= 1));
    socket.on("error", () => {});
    cleanups.push(() => socket.destroy());
    onConnect?.(socket);
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4 && buffer.length >= 4 + buffer.readInt32LE(0)) {
        const end = 4 + buffer.readInt32LE(0);
        const packet = {
          id: buffer.readInt32LE(4),
          type: buffer.readInt32LE(8),
          body: buffer.subarray(12, end - 2).toString("utf8"),
        };
        buffer = buffer.subarray(end);
        onPacket?.({ packet, socket });
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => server.close());
  const address = server.address();
  if (!address || typeof address !== "object") throw new Error("no address");
  return address.port;
}

/** Signs everyone in and passes commands on. */
function withLogin(
  onCommand: (args: { packet: Packet; socket: net.Socket }) => void,
): (args: { packet: Packet; socket: net.Socket }) => void {
  return ({ packet, socket }) => {
    if (packet.type === 3) {
      socket.write(
        Buffer.concat([
          encodeRconPacket({ id: packet.id, type: 0, body: "" }),
          encodeRconPacket({ id: packet.id, type: 2, body: "" }),
        ]),
      );
    } else onCommand({ packet, socket });
  };
}

const connect = (port: number, timeout = 1000) =>
  openRconConnection({ host: "127.0.0.1", port, password: "x", timeout });

const until = async (ready: () => boolean) => {
  for (let i = 0; i < 100 && !ready(); i++) await Bun.sleep(10);
};

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe("openRconConnection", () => {
  it("fails the login when the server talks something else", async () => {
    const port = await startServer({ onConnect: (socket) => socket.write("hi\r\n") });
    await expect(connect(port)).rejects.toThrow("not RCON");
    await until(() => open.value === 0);
    expect(open.value).toBe(0);
  });

  it("fails a command when the answer is not a packet", async () => {
    const port = await startServer({
      onPacket: withLogin(({ socket }) => socket.write("\0\0\0\0garbage")),
    });
    const connection = await connect(port);
    await expect(connection.command("status")).rejects.toThrow("not RCON");
    // Later commands fail right away instead of waiting for a dead connection.
    await expect(connection.command("status")).rejects.toThrow("not RCON");
  });

  it("closes the connection when the login times out or the run is aborted", async () => {
    const port = await startServer({});
    await expect(connect(port, 100)).rejects.toThrow("login timed out after 100ms");
    await until(() => open.value === 0);
    expect(open.value).toBe(0);

    const controller = new AbortController();
    const pending = openRconConnection({
      host: "127.0.0.1",
      port,
      password: "x",
      timeout: 5000,
      signal: controller.signal,
    });
    pending.catch(() => {});
    await until(() => open.value === 1);
    controller.abort();
    await expect(pending).rejects.toThrow("aborted");
    await until(() => open.value === 0);
    expect(open.value).toBe(0);
  });

  it("joins a response that arrives in pieces of any size", async () => {
    const port = await startServer({
      onPacket: withLogin(async ({ packet, socket }) => {
        socket.setNoDelay(true);
        const bytes = encodeRconPacket({ id: packet.id, type: 0, body: "players: 3" });
        for (const part of [bytes.subarray(0, 2), bytes.subarray(2, 17), bytes.subarray(17)]) {
          socket.write(part);
          await Bun.sleep(5);
        }
      }),
    });
    expect(await (await connect(port)).command("list")).toBe("players: 3");
  });

  it("joins a response split over packets, ended by a short packet or the end marker", async () => {
    const long = "a".repeat(4096);
    const port = await startServer({
      onPacket: withLogin(({ packet, socket }) => {
        if (packet.body === "short tail") {
          socket.write(
            Buffer.concat([
              encodeRconPacket({ id: packet.id, type: 0, body: long }),
              encodeRconPacket({ id: packet.id, type: 0, body: "tail" }),
            ]),
          );
        } else if (packet.body === "even") {
          socket.write(encodeRconPacket({ id: packet.id, type: 0, body: long }));
        } else {
          // The end marker, mirrored like Source does it.
          socket.write(encodeRconPacket({ id: packet.id, type: 0, body: "" }));
        }
      }),
    });
    const connection = await connect(port, 5000);
    expect(await connection.command("short tail")).toBe(`${long}tail`);
    const started = Date.now();
    expect(await connection.command("even")).toBe(long);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it("returns a long response from a server that ignores the end marker", async () => {
    const long = "a".repeat(5000);
    const port = await startServer({
      onPacket: withLogin(({ packet, socket }) => {
        if (packet.type === 2) {
          socket.write(encodeRconPacket({ id: packet.id, type: 0, body: long }));
        }
      }),
    });
    expect(await (await connect(port, 400)).command("list")).toBe(long);
  });
});

describe("RconHealthCheckStrategy with parallel items", () => {
  it("sends the next command after the answer of the one before", async () => {
    let busy = false;
    let overlapped = false;
    const port = await startServer({
      onPacket: withLogin(async ({ packet, socket }) => {
        overlapped ||= busy;
        busy = true;
        await Bun.sleep(20);
        busy = false;
        socket.write(encodeRconPacket({ id: packet.id, type: 0, body: `re ${packet.body}` }));
      }),
    });
    const { client, close } = await new RconHealthCheckStrategy().createClient({
      config: { host: "127.0.0.1", port, password: "x", timeout: 1000 },
    });
    const answers = await Promise.all(["one", "two", "three"].map((command) => client.exec(command)));
    expect(answers.map(({ response }) => response)).toEqual(["re one", "re two", "re three"]);
    expect(overlapped).toBe(false);
    await close();
  });
});
