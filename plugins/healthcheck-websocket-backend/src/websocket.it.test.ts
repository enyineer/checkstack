import { afterEach, expect, it } from "bun:test";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { WebSocketServer } from "ws";
import { setOutboundTrustProvider } from "@checkstack/backend-api/host";
import { describeItInProcess, freePort, selfSignedTls } from "@checkstack/test-utils-backend";
import { CloseCollector } from "./close-collector";
import { ConnectionCollector } from "./connection-collector";
import { MessageCollector } from "./message-collector";
import { WebSocketHealthCheckStrategy } from "./strategy";
import { openWebSocket } from "./ws-session";

const cleanups: Array<() => void> = [];
afterEach(() => {
  setOutboundTrustProvider(undefined);
  for (const cleanup of cleanups.splice(0)) cleanup();
});

interface Seen {
  headers: http.IncomingHttpHeaders;
  protocol: string | undefined;
}

/** An in-process WebSocket server: greets, echoes, closes on command. */
async function startServer({
  tlsMaterial,
  greeting,
  replyAfterMs,
}: {
  tlsMaterial?: { key: string; cert: string };
  greeting?: string;
  replyAfterMs?: number;
} = {}) {
  const port = await freePort();
  const seen: Seen[] = [];
  const server = tlsMaterial
    ? https.createServer({ key: tlsMaterial.key, cert: tlsMaterial.cert })
    : http.createServer();
  const wss = new WebSocketServer({ server, handleProtocols: (protocols) => [...protocols][0] ?? false });
  wss.on("connection", (socket, request) => {
    seen.push({ headers: request.headers, protocol: socket.protocol });
    if (greeting) socket.send(greeting);
    socket.on("message", (data) => {
      const text = data.toString();
      if (text === "close-4000") socket.close(4000, "bye");
      else if (text === "silent") return;
      else if (replyAfterMs === undefined) socket.send(`echo:${text}`);
      else setTimeout(() => socket.send(`echo:${text}`), replyAfterMs);
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  cleanups.push(() => {
    for (const client of wss.clients) client.terminate();
    wss.close();
    server.close();
  });
  return { port, seen, server };
}

type Client = Awaited<ReturnType<WebSocketHealthCheckStrategy["createClient"]>>["client"];
async function withClient<T>({
  config,
  run,
}: {
  config: Record<string, unknown>;
  run: (client: Client) => Promise<T>;
}): Promise<T> {
  const connected = await new WebSocketHealthCheckStrategy().createClient({ config: { timeout: 5000, ...config } });
  try {
    return await run(connected.client);
  } finally {
    await connected.close();
  }
}
const connection = ({ client }: { client: Client }) =>
  new ConnectionCollector().execute({ config: {}, client, pluginId: "healthcheck-websocket" });
const message = ({ client, send, waitMs = 2000 }: { client: Client; send?: string; waitMs?: number }) =>
  new MessageCollector().execute({ config: { ...(send === undefined ? {} : { send }), waitMs }, client, pluginId: "healthcheck-websocket" });
const close = ({ client }: { client: Client }) =>
  new CloseCollector().execute({ config: { waitMs: 2000 }, client, pluginId: "healthcheck-websocket" });

describeItInProcess("websocket: ws://", () => {
  it("connects, sends headers and a subprotocol, and reports the handshake", async () => {
    const { port, seen } = await startServer();
    const out = await withClient({
      config: {
        url: `ws://127.0.0.1:${port}/`,
        subprotocols: ["chat"],
        headers: [{ name: "X-Probe", value: "yes" }],
        bearerToken: "tok-123",
      },
      run: (client) => connection({ client }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.connected).toBe(true);
    expect(out.result.upgradeStatus).toBe(101);
    expect(out.result.subprotocol).toBe("chat");
    expect(out.result.tlsEstablished).toBe(false);
    expect(seen[0]?.headers["x-probe"]).toBe("yes");
    expect(seen[0]?.headers["authorization"]).toBe("Bearer tok-123");
  });

  it("send a message and get the echo, with the time to the first message", async () => {
    const { port } = await startServer();
    const out = await withClient({
      config: { url: `ws://127.0.0.1:${port}/` },
      run: (client) => message({ client, send: "ping" }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.received).toBe(true);
    expect(out.result.message).toBe("echo:ping");
    expect(out.result.firstMessageMs).toBeGreaterThanOrEqual(0);
  });

  it("a greeting the server sends on its own is the first message", async () => {
    const { port } = await startServer({ greeting: "welcome" });
    const out = await withClient({
      config: { url: `ws://127.0.0.1:${port}/` },
      run: (client) => message({ client }),
    });
    expect(out.result.message).toBe("welcome");
  });

  it("no reply within the wait is received=false, not an error", async () => {
    const { port } = await startServer();
    const out = await withClient({
      config: { url: `ws://127.0.0.1:${port}/` },
      run: (client) => message({ client, send: "silent", waitMs: 300 }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.received).toBe(false);
    expect(out.result.message).toBeUndefined();
  });

  it("reports the close code when the server closes while we wait", async () => {
    const { port } = await startServer();
    const out = await withClient({
      config: { url: `ws://127.0.0.1:${port}/` },
      run: async (client) => ({ message: await message({ client, send: "close-4000" }), close: await close({ client }) }),
    });
    expect(out.message.result.received).toBe(false);
    expect(out.message.result.closeCode).toBe(4000);
    expect(out.close.result.closedByServer).toBe(true);
    expect(out.close.result.closeCode).toBe(4000);
  });

  it("closes gracefully with code 1000", async () => {
    const { port } = await startServer();
    const out = await withClient({
      config: { url: `ws://127.0.0.1:${port}/` },
      run: (client) => close({ client }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.closed).toBe(true);
    expect(out.result.closeCode).toBe(1000);
    expect(out.result.closedByServer).toBe(false);
  });

  it("items that run at the same time each get their own reply, and the close waits for them", async () => {
    const { port } = await startServer({ replyAfterMs: 30 });
    const out = await withClient({
      config: { url: `ws://127.0.0.1:${port}/` },
      run: (client) =>
        Promise.all([
          close({ client }),
          message({ client, send: "a" }),
          connection({ client }),
          message({ client, send: "b" }),
          message({ client, send: "c" }),
        ]),
    });
    const [closed, a, connected, b, c] = out;
    expect([a, b, c].map((item) => item.result.message)).toEqual(["echo:a", "echo:b", "echo:c"]);
    expect(b.result.firstMessageMs).toBeGreaterThanOrEqual(25);
    expect(connected.result.connected).toBe(true);
    expect(closed.result).toMatchObject({ closed: true, closeCode: 1000, closedByServer: false });
  });

  it("two items that only wait take two messages, and none waits on a connection that is gone", async () => {
    const { port } = await startServer({ greeting: "welcome" });
    const started = Date.now();
    const out = await withClient({
      config: { url: `ws://127.0.0.1:${port}/` },
      run: (client) =>
        Promise.all([
          message({ client }),
          message({ client, waitMs: 100 }),
          message({ client, send: "close-4000" }),
          message({ client, send: "late", waitMs: 10_000 }),
        ]),
    });
    expect(out.map((item) => item.result.message)).toEqual(["welcome", undefined, undefined, undefined]);
    expect(out[3]?.result.closeCode).toBe(4000);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("a greeting no item has taken is left for an item that only waits, also after a sending item", async () => {
    const { port } = await startServer({ greeting: "welcome", replyAfterMs: 30 });
    const out = await withClient({
      config: { url: `ws://127.0.0.1:${port}/` },
      run: async (client) => {
        // Let the greeting arrive first, so the sending item has to skip it.
        await Bun.sleep(50);
        return Promise.all([
          message({ client, send: "a" }),
          message({ client, waitMs: 300 }),
          message({ client, send: "b" }),
          message({ client, waitMs: 100 }),
        ]);
      },
    });
    expect(out.map((item) => item.result.message)).toEqual(["echo:a", "welcome", "echo:b", undefined]);
  });

  it("a refused upgrade (401) is a metric, not an error", async () => {
    const port = await freePort();
    const server = http.createServer((_request, response) => {
      response.statusCode = 404;
      response.end("no socket here");
    });
    server.on("upgrade", (_request, socket) => {
      socket.write("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      socket.destroy();
    });
    await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
    cleanups.push(() => server.close());
    const out = await withClient({
      config: { url: `ws://127.0.0.1:${port}/` },
      run: async (client) => ({ connection: await connection({ client }), message: await message({ client, send: "x", waitMs: 200 }) }),
    });
    expect(out.connection.error).toBeUndefined();
    expect(out.connection.result.connected).toBe(false);
    expect(out.connection.result.upgradeStatus).toBe(401);
    expect(out.message.result.received).toBe(false);
  });

  it("a closed port rejects createClient quickly (transport failure)", async () => {
    const port = await freePort();
    const started = Date.now();
    await expect(
      new WebSocketHealthCheckStrategy().createClient({ config: { url: `ws://127.0.0.1:${port}/`, timeout: 2000 } }),
    ).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("a server that never answers the handshake times out (transport failure)", async () => {
    const port = await freePort();
    const server = net.createServer(() => {});
    await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
    cleanups.push(() => server.close());
    await expect(
      new WebSocketHealthCheckStrategy().createClient({ config: { url: `ws://127.0.0.1:${port}/`, timeout: 400 } }),
    ).rejects.toThrow();
  });

  it("refuses cloud-metadata targets and non-websocket schemes", async () => {
    await expect(
      new WebSocketHealthCheckStrategy().createClient({ config: { url: "ws://169.254.169.254/latest" } }),
    ).rejects.toThrow(/denied egress range/);
    await expect(
      new WebSocketHealthCheckStrategy().createClient({ config: { url: "http://example.com/" } }),
    ).rejects.toThrow(/ws:\/\/ or wss:\/\//);
  });

  it("closes the DNS rebind gap: the connection goes to the validated address, not a fresh DNS answer", async () => {
    const { port } = await startServer();
    const session = await openWebSocket({
      options: {
        // A name that cannot resolve: only the pinned address can work.
        url: new URL(`ws://rebind.invalid:${port}/`),
        protocols: [],
        headers: {},
        pinnedIp: "127.0.0.1",
        pinnedFamily: 4,
        proxy: undefined,
        rejectUnauthorized: true,
        ca: undefined,
        timeoutMs: 3000,
        maxMessageBytes: 1024,
      },
    });
    expect(session.info.connected).toBe(true);
    session.dispose();
  });
});

describeItInProcess("websocket: wss://", () => {
  it("verifies a certificate from the trusted CA", async () => {
    const material = selfSignedTls({ commonName: "localhost", hosts: ["localhost", "127.0.0.1"] });
    const { port } = await startServer({ tlsMaterial: material });
    setOutboundTrustProvider(async () => [material.ca]);
    const out = await withClient({
      config: { url: `wss://127.0.0.1:${port}/` },
      run: async (client) => ({ connection: await connection({ client }), message: await message({ client, send: "secure" }) }),
    });
    expect(out.connection.result.tlsEstablished).toBe(true);
    expect(out.connection.result.certValid).toBe(true);
    expect(out.message.result.message).toBe("echo:secure");
  });

  it("an untrusted certificate: a transport failure when verifying, certValid=false when not", async () => {
    const material = selfSignedTls({ commonName: "localhost", hosts: ["localhost", "127.0.0.1"] });
    const { port } = await startServer({ tlsMaterial: material });
    await expect(
      new WebSocketHealthCheckStrategy().createClient({ config: { url: `wss://127.0.0.1:${port}/`, timeout: 3000 } }),
    ).rejects.toThrow();
    const out = await withClient({
      config: { url: `wss://127.0.0.1:${port}/`, verifyCertificate: false },
      run: (client) => connection({ client }),
    });
    expect(out.result.connected).toBe(true);
    expect(out.result.tlsEstablished).toBe(true);
    expect(out.result.certValid).toBe(false);
  });
});

describeItInProcess("websocket: through an egress proxy", () => {
  it("uses HTTP_PROXY (the proxy is the egress boundary) and still completes the exchange", async () => {
    const { port } = await startServer();
    const connects: string[] = [];
    const proxy = http.createServer();
    proxy.on("connect", (request, clientSocket, head) => {
      connects.push(request.url ?? "");
      const [host, targetPort] = (request.url ?? "").split(":");
      const upstream = net.connect(Number(targetPort), host ?? "127.0.0.1", () => {
        clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        upstream.write(head);
        upstream.pipe(clientSocket);
        clientSocket.pipe(upstream);
      });
      upstream.on("error", () => clientSocket.destroy());
      clientSocket.on("error", () => upstream.destroy());
    });
    const proxyPort = await freePort();
    await new Promise<void>((resolve) => proxy.listen(proxyPort, "127.0.0.1", resolve));
    cleanups.push(() => proxy.close());
    const saved = process.env.HTTP_PROXY;
    process.env.HTTP_PROXY = `http://127.0.0.1:${proxyPort}`;
    try {
      const out = await withClient({
        config: { url: `ws://127.0.0.1:${port}/` },
        run: async (client) => ({ connection: await connection({ client }), message: await message({ client, send: "via-proxy" }) }),
      });
      expect(out.connection.result.viaProxy).toBe(true);
      expect(out.connection.result.connected).toBe(true);
      expect(out.message.result.message).toBe("echo:via-proxy");
      expect(connects.length).toBeGreaterThan(0);
    } finally {
      if (saved === undefined) delete process.env.HTTP_PROXY;
      else process.env.HTTP_PROXY = saved;
    }
  });
});
