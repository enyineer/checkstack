import { describe, expect, it } from "bun:test";
import net from "node:net";
import { openMqttSession } from "./mqtt-session";

/** A broker that accepts the connection and answers SUBSCRIBE with `code`. */
async function broker({ code }: { code: number }) {
  const sockets: net.Socket[] = [];
  const server = net.createServer((socket) => {
    sockets.push(socket);
    socket.on("error", () => {});
    socket.on("data", (data: Buffer) => {
      const type = (data[0] ?? 0) >> 4;
      if (type === 1) socket.write(Buffer.from([0x20, 0x02, 0x00, 0x00]));
      if (type === 8) {
        socket.write(
          Buffer.from([0x90, 0x03, data[2] ?? 0, data[3] ?? 0, code]),
        );
      }
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("port");
  return {
    port: address.port,
    stop: () => {
      for (const socket of sockets) socket.destroy();
      server.close();
    },
  };
}

describe("a refused subscription", () => {
  it("is a result, not a transport failure", async () => {
    const server = await broker({ code: 0x80 });
    const session = await openMqttSession({
      options: {
        ip: "127.0.0.1",
        host: "127.0.0.1",
        port: server.port,
        secure: false,
        username: undefined,
        password: undefined,
        allowInsecureAuth: false,
        rejectUnauthorized: true,
        ca: undefined,
        timeoutMs: 2000,
      },
    });
    try {
      await expect(
        session.read({ topic: "secret", qos: 1, waitMs: 100 }),
      ).resolves.toMatchObject({ subscribed: false, received: false });
    } finally {
      await session.close();
      server.stop();
    }
  }, 5000);
});
