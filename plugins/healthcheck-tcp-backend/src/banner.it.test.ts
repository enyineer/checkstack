import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { createServer, type Server, type Socket } from "node:net";
import { describeItInProcess, freePort, runProbe } from "@checkstack/test-utils-backend";
import { BannerCollector } from "./banner-collector";
import { TcpHealthCheckStrategy } from "./strategy";

// Real TCP sockets: the REAL strategy (default Bun.connect socket factory) and
// the REAL banner collector against `node:net` servers.

const strategy = new TcpHealthCheckStrategy();
const collector = new BannerCollector();

function listen({ onConnection }: { onConnection: (socket: Socket) => void }): Promise<{
  server: Server;
  port: number;
}> {
  return new Promise((resolve) => {
    const server = createServer(onConnection);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({ server, port: typeof address === "object" && address ? address.port : 0 });
    });
  });
}

function probe({
  port,
  readTimeout = 3000,
  rules,
}: {
  port: number;
  readTimeout?: number;
  rules?: unknown;
}) {
  return runProbe({
    strategy,
    strategyConfig: { host: "127.0.0.1", port, timeout: 5000 },
    collector,
    collectorConfig: { timeout: readTimeout },
    rules,
  });
}

describeItInProcess("TCP strategy + banner collector (real sockets)", () => {
  const sockets = new Set<Socket>();
  let bannerServer: { server: Server; port: number };
  let silentServer: { server: Server; port: number };

  beforeAll(async () => {
    const track = (socket: Socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      socket.on("error", () => {});
    };
    bannerServer = await listen({
      onConnection: (socket) => {
        track(socket);
        socket.write("SSH-2.0-ItServer_1.0\r\n");
      },
    });
    silentServer = await listen({ onConnection: track });
  });

  afterAll(async () => {
    for (const socket of sockets) socket.destroy();
    await Promise.all(
      [bannerServer, silentServer].map(
        ({ server }) => new Promise<void>((resolve) => server.close(() => resolve())),
      ),
    );
  });

  it("an open port connects and the banner is read and assertable", async () => {
    const outcome = await probe({
      port: bannerServer.port,
      rules: [
        { field: "hasBanner", operator: "equals", value: true },
        { field: "banner", operator: "contains", value: "SSH-2.0" },
      ],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.banner).toBe("SSH-2.0-ItServer_1.0\r\n");
    expect(outcome.result?.hasBanner).toBe(true);
    expect(outcome.verdict).toBe("healthy");
  });

  it("records the connect latency on the strategy client", async () => {
    const connected = await strategy.createClient({ config: {
      host: "127.0.0.1",
      port: bannerServer.port,
      timeout: 5000,
    } });
    try {
      expect(connected.timings?.connectMs).toBeGreaterThanOrEqual(0);
      expect(connected.timings?.connectMs).toBeLessThan(2000);
    } finally {
      connected.close();
    }
  });

  it("a server that sends nothing is a completed probe with hasBanner=false", async () => {
    const outcome = await probe({
      port: silentServer.port,
      readTimeout: 300,
      rules: [{ field: "hasBanner", operator: "equals", value: false }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.banner).toBeUndefined();
    expect(outcome.result?.hasBanner).toBe(false);
    expect(outcome.verdict).toBe("healthy");
  });

  it("a closed port is a transport failure (connection refused)", async () => {
    const outcome = await probe({ port: await freePort() });
    expect(outcome.transportFailure).toBeTruthy();
    expect(outcome.verdict).toBe("unhealthy");
    expect(outcome.result).toBeUndefined();
  });
});
