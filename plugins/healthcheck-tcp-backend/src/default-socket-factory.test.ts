import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  MAX_BANNER_CHARS,
  TcpHealthCheckStrategy,
  defaultSocketFactory,
} from "./strategy";

/**
 * Regression tests for the REAL Bun.connect-backed socket factory.
 *
 * A refused connection used to reject the floating `Bun.connect(...)` promise
 * instead of calling `socket.error`, producing an unhandled rejection that
 * crashed the whole backend. These tests use real sockets on loopback.
 */

/** Reserve an ephemeral port, then close the listener so the port is closed. */
const getClosedPort = (): number => {
  const listener = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: { data() {} },
  });
  const port = listener.port;
  listener.stop(true);
  return port;
};

/** Let any stray rejection reach the process-level handler. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("defaultSocketFactory (real Bun.connect)", () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => {
    unhandled.push(reason);
  };

  beforeEach(() => {
    unhandled.length = 0;
    process.on("unhandledRejection", onUnhandled);
  });

  afterEach(() => {
    process.off("unhandledRejection", onUnhandled);
  });

  it("rejects connect() cleanly on a refused port, with no unhandled rejection", async () => {
    const port = getClosedPort();
    const socket = defaultSocketFactory();

    await expect(
      socket.connect({ host: "127.0.0.1", port }),
    ).rejects.toBeInstanceOf(Error);

    await flush();
    expect(unhandled).toEqual([]);
  });

  it("createClient throws (transport failure) on a refused port instead of crashing out of band", async () => {
    const port = getClosedPort();
    const strategy = new TcpHealthCheckStrategy();

    await expect(
      strategy.createClient({
        config: { host: "127.0.0.1", port, timeout: 1000 },
      }),
    ).rejects.toBeInstanceOf(Error);

    await flush();
    expect(unhandled).toEqual([]);
  });

  it("connects and reads a banner from a listening port", async () => {
    const listener = Bun.listen({
      hostname: "127.0.0.1",
      port: 0,
      socket: {
        open(sock) {
          sock.write("SSH-2.0-test\r\n");
        },
        data() {},
      },
    });

    try {
      const strategy = new TcpHealthCheckStrategy();
      const connected = await strategy.createClient({
        config: {
          host: "127.0.0.1",
          port: listener.port,
          timeout: 1000,
        },
      });
      const result = await connected.client.exec({
        type: "read",
        timeout: 1000,
      });
      connected.close();

      expect(result.connected).toBe(true);
      expect(result.banner).toContain("SSH-2.0-test");
    } finally {
      listener.stop(true);
    }
  });

  it("keeps a bounded part of an endless banner and hangs up", async () => {
    let closed = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const chunk = "x".repeat(256 * 1024);
    const listener = Bun.listen({
      hostname: "127.0.0.1",
      port: 0,
      socket: {
        open(sock) {
          timer = setInterval(() => sock.write(chunk), 2);
        },
        data() {},
        close() {
          closed = true;
          clearInterval(timer);
        },
      },
    });
    const socket = defaultSocketFactory();
    try {
      await socket.connect({ host: "127.0.0.1", port: listener.port });
      for (let i = 0; i < 100 && !closed; i++) await flush();
      expect(closed).toBe(true);
      const banner = await socket.read(1000);
      expect(banner?.length).toBe(MAX_BANNER_CHARS);
    } finally {
      clearInterval(timer);
      socket.close();
      listener.stop(true);
    }
  });
});
