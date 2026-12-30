import { afterEach, describe, expect, it } from "bun:test";
import net from "node:net";
import { openLdapSession } from "./ldap-session";

/**
 * A directory that accepts StartTLS and then never answers the handshake.
 * `closed` resolves when the client gives the connection up.
 */
async function stallingServer() {
  const { promise: closed, resolve } = Promise.withResolvers<void>();
  const sockets: net.Socket[] = [];
  const server = net.createServer((socket) => {
    sockets.push(socket);
    socket.on("error", () => {});
    socket.on("close", () => resolve());
    socket.once("data", (request: Buffer) => {
      const id = request[request.indexOf(Buffer.from([0x02, 0x01])) + 2] ?? 1;
      // ExtendedResponse, resultCode success.
      socket.write(
        Buffer.from([
          0x30, 0x0c, 0x02, 0x01, id, 0x78, 0x07, 0x0a, 0x01, 0x00, 0x04, 0x00,
          0x04, 0x00,
        ]),
      );
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("port");
  return {
    port: address.port,
    closed,
    stop: () => {
      for (const socket of sockets) socket.destroy();
      server.close();
    },
  };
}

let stop: (() => void) | undefined;
afterEach(() => stop?.());

const options = (port: number) => ({
  ip: "127.0.0.1",
  host: "127.0.0.1",
  port,
  security: "starttls" as const,
  bindDn: undefined,
  password: undefined,
  allowInsecureBind: false,
  rejectUnauthorized: true,
  ca: undefined,
});

describe("a StartTLS handshake that stalls", () => {
  it("fails at the timeout and closes the connection", async () => {
    const server = await stallingServer();
    stop = server.stop;
    await expect(
      openLdapSession({ options: { ...options(server.port), timeoutMs: 200 } }),
    ).rejects.toThrow("StartTLS timed out");
    await server.closed;
  }, 5000);

  it("ends when the run is aborted", async () => {
    const server = await stallingServer();
    stop = server.stop;
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);
    await expect(
      openLdapSession({
        options: {
          ...options(server.port),
          timeoutMs: 30_000,
          signal: controller.signal,
        },
      }),
    ).rejects.toThrow("StartTLS was aborted");
    await server.closed;
  }, 5000);
});
