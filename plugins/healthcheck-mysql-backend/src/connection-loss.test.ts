import { afterEach, describe, expect, it } from "bun:test";
import net from "node:net";
import mysql from "mysql2";
import { MysqlHealthCheckStrategy } from "./strategy";

// The real driver against a server that signs everyone in and then misbehaves.

const open = new Set<net.Socket>();
const cleanups: Array<() => void> = [];

async function startServer({
  onStatement,
}: {
  onStatement: (socket: net.Socket) => void;
}): Promise<number> {
  open.clear();
  const server = net.createServer((socket) => {
    open.add(socket);
    socket.on("close", () => open.delete(socket));
    socket.on("error", () => {});
    cleanups.push(() => socket.destroy());
    const connection = mysql.createConnection({ isServer: true, stream: socket } as mysql.ConnectionOptions);
    connection.on("error", () => {});
    Reflect.apply(Reflect.get(connection, "serverHandshake"), connection, [
      {
        protocolVersion: 10,
        serverVersion: "8.0.0",
        connectionId: 1,
        statusFlags: 2,
        characterSet: 8,
        // Everything but SSL.
        capabilityFlags: 0xff_ff_f7_ff,
      },
    ]);
    connection.on("stmt_prepare", () => onStatement(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => server.close());
  const address = server.address();
  if (!address || typeof address !== "object") throw new Error("no address");
  return address.port;
}

const connect = ({ port, timeout, signal }: { port: number; timeout: number; signal?: AbortSignal }) =>
  new MysqlHealthCheckStrategy().createClient({
    config: { host: "127.0.0.1", port, database: "d", user: "u", password: "", timeout },
    ...(signal ? { signal } : {}),
  });

const untilClosed = async () => {
  for (let i = 0; i < 100 && open.size > 0; i++) await Bun.sleep(10);
  return open.size;
};

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe("a MySQL server that stops answering", () => {
  it("closes the connection when a query times out, and fails what waited behind it", async () => {
    const port = await startServer({ onStatement: () => {} });
    const { client, close } = await connect({ port, timeout: 200 });
    const results = await Promise.all([
      client.exec({ query: "select 1" }),
      client.exec({ query: "select 2" }),
    ]);
    expect(results[0]?.error).toContain("timeout");
    expect(results[1]?.error).toBeDefined();
    expect(await untilClosed()).toBe(0);
    await close();
  });

  it("closes the connection when the run is aborted during a query", async () => {
    let started = 0;
    const port = await startServer({ onStatement: () => started++ });
    const controller = new AbortController();
    const { client } = await connect({ port, timeout: 5000, signal: controller.signal });
    const result = client.exec({ query: "select 1" });
    for (let i = 0; i < 100 && started === 0; i++) await Bun.sleep(5);
    controller.abort();
    expect(await untilClosed()).toBe(0);
    expect((await result).error).toBeDefined();
  });

  it("reports a connection lost during queries and carries on", async () => {
    const port = await startServer({ onStatement: (socket) => socket.resetAndDestroy() });
    const { client, close } = await connect({ port, timeout: 2000 });
    const results = await Promise.all([
      client.exec({ query: "select 1" }),
      client.exec({ query: "select 2" }),
    ]);
    for (const result of results) expect(result.error).toBeDefined();
    await close();
    // An unhandled 'error' event would surface here and fail the test.
    await Bun.sleep(20);
  });
});

describe("a server that is not MySQL", () => {
  it.each(["hi\r\n", "\u0001\0\0\0x", "\0\0\0\0", "\xFF".repeat(300), "HTTP/1.1 400 Bad Request\r\n\r\n"])(
    "rejects the connect on %j",
    async (bytes) => {
      const server = net.createServer((socket) => {
        socket.on("error", () => {});
        cleanups.push(() => socket.destroy());
        socket.write(Buffer.from(bytes, "latin1"));
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      cleanups.push(() => server.close());
      const address = server.address();
      if (!address || typeof address !== "object") throw new Error("no address");
      await expect(connect({ port: address.port, timeout: 200 })).rejects.toThrow();
      await Bun.sleep(20);
    },
  );
});
