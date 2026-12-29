import { afterEach, describe, expect, it } from "bun:test";
import net from "node:net";
import { freePort } from "@checkstack/test-utils-backend";
import { RedisHealthCheckStrategy } from "./strategy";

// The real driver against servers that fail: a run must leave nothing behind.

const cleanups: Array<() => void> = [];
const state = { open: 0, accepted: 0 };

async function startServer({
  port = 0,
  onConnect = () => {},
}: {
  port?: number;
  onConnect?: (socket: net.Socket) => void;
}): Promise<number> {
  state.open = 0;
  state.accepted = 0;
  const server = net.createServer((socket) => {
    state.open += 1;
    state.accepted += 1;
    socket.on("close", () => (state.open -= 1));
    socket.on("error", () => {});
    socket.on("data", () => {});
    cleanups.push(() => socket.destroy());
    onConnect(socket);
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  cleanups.push(() => server.close());
  const address = server.address();
  if (!address || typeof address !== "object") throw new Error("no address");
  return address.port;
}

const connect = ({ port, timeout, signal }: { port: number; timeout: number; signal?: AbortSignal }) =>
  new RedisHealthCheckStrategy().createClient({
    config: { host: "127.0.0.1", port, timeout },
    ...(signal ? { signal } : {}),
  });

const until = async (ready: () => boolean) => {
  for (let i = 0; i < 100 && !ready(); i++) await Bun.sleep(10);
};

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe("a failed Redis run", () => {
  it("does not connect again once the server is back", async () => {
    const port = await freePort();
    for (let i = 0; i < 3; i++) {
      await expect(connect({ port, timeout: 500 })).rejects.toThrow("ECONNREFUSED");
    }
    await startServer({ port });
    // The driver's default first retries come after 50, 100 and 150 ms.
    await Bun.sleep(400);
    expect(state.accepted).toBe(0);
  });

  it("closes the socket when the server never answers", async () => {
    const port = await startServer({});
    await expect(connect({ port, timeout: 100 })).rejects.toThrow();
    await until(() => state.open === 0);
    expect(state).toEqual({ open: 0, accepted: 1 });
  });

  it("closes the socket when the run is aborted during the connect", async () => {
    const port = await startServer({});
    const controller = new AbortController();
    const pending = connect({ port, timeout: 5000, signal: controller.signal });
    pending.catch(() => {});
    await until(() => state.open === 1);
    controller.abort();
    await expect(pending).rejects.toThrow();
    await until(() => state.open === 0);
    expect(state).toEqual({ open: 0, accepted: 1 });
  });

  it("closes the socket when the server refuses the login or talks something else", async () => {
    for (const answer of ["-WRONGPASS invalid password\r\n".repeat(3), "hi\r\n", "\xFF".repeat(300)]) {
      const port = await startServer({ onConnect: (socket) => socket.write(Buffer.from(answer, "latin1")) });
      await expect(connect({ port, timeout: 200 })).rejects.toThrow();
      await until(() => state.open === 0);
      await Bun.sleep(100);
      expect(state).toEqual({ open: 0, accepted: 1 });
    }
  });
});
