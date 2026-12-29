import { afterEach, describe, expect, it } from "bun:test";
import net from "node:net";
import { PostgresHealthCheckStrategy } from "./strategy";

// The real driver against a server that signs everyone in and then misbehaves.

const cleanups: Array<() => void> = [];

function message({ type, body }: { type: string; body: Buffer }): Buffer {
  const length = Buffer.alloc(4);
  length.writeInt32BE(body.length + 4);
  return Buffer.concat([Buffer.from(type), length, body]);
}

const SIGNED_IN = Buffer.concat([
  message({ type: "R", body: Buffer.alloc(4) }),
  message({ type: "Z", body: Buffer.from("I") }),
]);

async function startServer({
  onStartup = (socket) => socket.write(SIGNED_IN),
  onQuery = () => {},
}: {
  onStartup?: (socket: net.Socket, parameters: string) => void;
  onQuery?: (socket: net.Socket) => void;
}): Promise<number> {
  const server = net.createServer((socket) => {
    let started = false;
    socket.on("error", () => {});
    cleanups.push(() => socket.destroy());
    socket.on("data", (chunk) => {
      if (started) {
        if (chunk.toString("latin1").startsWith("Q")) onQuery(socket);
        return;
      }
      started = true;
      onStartup(socket, chunk.toString("latin1"));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => server.close());
  const address = server.address();
  if (!address || typeof address !== "object") throw new Error("no address");
  return address.port;
}

const connect = ({ port, timeout = 2000 }: { port: number; timeout?: number }) =>
  new PostgresHealthCheckStrategy().createClient({
    config: { host: "127.0.0.1", port, database: "d", user: "u", password: "p", timeout },
  });

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe("a PostgreSQL connection that drops during a query", () => {
  it.each([
    ["closed", (socket: net.Socket) => socket.end()],
    ["reset", (socket: net.Socket) => socket.resetAndDestroy()],
  ] as const)("is reported by every item when %s", async (_name, onQuery) => {
    const port = await startServer({ onQuery: (socket) => onQuery(socket) });
    const { client, close } = await connect({ port });
    const results = await Promise.all([
      client.exec({ query: "select 1" }),
      client.exec({ query: "select 2" }),
    ]);
    for (const result of results) expect(result.error).toBeDefined();
    await close();
    // An unhandled 'error' event would surface here and fail the test.
    await Bun.sleep(20);
  });

  it("rejects the connect when the server talks something else", async () => {
    for (const bytes of ["hi\r\n", "R\0\0\0\u0001", "Z\0\0\0\0", "E\0\0\0\u0005x", "\xFF".repeat(300)]) {
      const port = await startServer({
        onStartup: (socket) => socket.write(Buffer.from(bytes, "latin1")),
      });
      await expect(connect({ port, timeout: 200 })).rejects.toThrow();
    }
    await Bun.sleep(20);
  });
});

describe("a connection pooler that refuses statement_timeout", () => {
  const refuse = ({ text }: { text: string }) =>
    message({ type: "E", body: Buffer.from(`SFATAL\0VFATAL\0C08P01\0M${text}\0\0`) });

  it("connects without the parameter", async () => {
    const startups: string[] = [];
    const port = await startServer({
      onStartup: (socket, parameters) => {
        startups.push(parameters);
        if (parameters.includes("statement_timeout")) {
          socket.end(refuse({ text: "unsupported startup parameter: statement_timeout" }));
        } else socket.write(SIGNED_IN);
      },
    });
    const { close } = await connect({ port });
    expect(startups).toHaveLength(2);
    await close();
  });

  it("does not try again after another refusal", async () => {
    let attempts = 0;
    const port = await startServer({
      onStartup: (socket) => {
        attempts++;
        socket.end(refuse({ text: "no such database: d" }));
      },
    });
    await expect(connect({ port })).rejects.toThrow("no such database");
    expect(attempts).toBe(1);
  });
});
