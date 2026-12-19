import { afterEach, describe, expect, it } from "bun:test";
import net from "node:net";
import tls from "node:tls";
import { selfSignedTls, freePort } from "@checkstack/test-utils-backend";
import {
  connectGuardedTcp,
  connectGuardedTls,
  describeTlsPeer,
  SocketLineReader,
  upgradeToTls,
} from "./index";

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

const cert = selfSignedTls({ commonName: "localhost", hosts: ["localhost", "127.0.0.1"] });

/** A tiny line server: greets, upgrades on STARTTLS, answers PING over TLS. */
async function startServer({ implicitTls = false }: { implicitTls?: boolean } = {}) {
  const port = await freePort();
  const handle = (socket: net.Socket | tls.TLSSocket) => {
    socket.on("error", () => {});
    let buffered = "";
    socket.write("220 hello\r\n");
    socket.on("data", (chunk) => {
      buffered += chunk.toString();
      if (buffered.includes("STARTTLS\r\n") && !(socket instanceof tls.TLSSocket)) {
        buffered = "";
        socket.write("220 go ahead\r\n");
        const secure = new tls.TLSSocket(socket, {
          isServer: true,
          key: cert.key,
          cert: cert.cert,
        });
        secure.on("error", () => {});
        secure.on("data", () => secure.write("250 secure\r\n"));
      }
    });
  };
  const server = implicitTls
    ? tls.createServer({ key: cert.key, cert: cert.cert }, handle)
    : net.createServer(handle);
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  cleanups.push(() => server.close());
  return { port };
}

describe("net-probe-utils", () => {
  it("reads lines and upgrades a plaintext connection with STARTTLS", async () => {
    const { port } = await startServer();
    const { socket } = await connectGuardedTcp({ host: "127.0.0.1", port, timeoutMs: 3000 });
    cleanups.push(() => socket.destroy());
    const reader = new SocketLineReader(socket);
    expect(await reader.readLine({ timeoutMs: 2000 })).toBe("220 hello");
    socket.write("STARTTLS\r\n");
    expect(await reader.readLine({ timeoutMs: 2000 })).toBe("220 go ahead");
    expect(reader.detach().leftover).toBe(false);
    const secured = await upgradeToTls({
      socket,
      host: "127.0.0.1",
      trust: { ca: [cert.ca], servername: "localhost" },
      timeoutMs: 3000,
    });
    cleanups.push(() => secured.socket.destroy());
    expect(secured.socket.authorized).toBe(true);
    const secureReader = new SocketLineReader(secured.socket);
    secured.socket.write("PING\r\n");
    expect(await secureReader.readLine({ timeoutMs: 2000 })).toBe("250 secure");
    const peer = describeTlsPeer({ socket: secured.socket });
    expect(peer.authorized).toBe(true);
    expect(peer.subject).toBe("localhost");
    expect(peer.daysRemaining).toBeGreaterThan(300);
  });

  it("rejects an untrusted certificate when verification is on, reports it when off", async () => {
    const { port } = await startServer({ implicitTls: true });
    await expect(
      connectGuardedTls({ host: "127.0.0.1", port, timeoutMs: 3000, trust: { servername: "localhost" } }),
    ).rejects.toThrow();
    const lenient = await connectGuardedTls({
      host: "127.0.0.1",
      port,
      timeoutMs: 3000,
      trust: { rejectUnauthorized: false },
    });
    cleanups.push(() => lenient.socket.destroy());
    const peer = describeTlsPeer({ socket: lenient.socket });
    expect(peer.authorized).toBe(false);
    expect(peer.authorizationError).toBeTruthy();
    expect(peer.selfSigned).toBe(true);
  });

  it("flags bytes the server sent before the TLS handshake", async () => {
    const { port } = await startServer();
    const { socket } = await connectGuardedTcp({ host: "127.0.0.1", port, timeoutMs: 3000 });
    cleanups.push(() => socket.destroy());
    const reader = new SocketLineReader(socket);
    await reader.readLine({ timeoutMs: 2000 });
    socket.write("STARTTLS\r\n");
    await Bun.sleep(50);
    expect(reader.detach().leftover).toBe(true);
  });

  it("refuses a cloud-metadata target before connecting", async () => {
    await expect(
      connectGuardedTcp({ host: "169.254.169.254", port: 80, timeoutMs: 1000 }),
    ).rejects.toThrow(/denied egress range/);
  });

  it("times out waiting for a silent server and reports a closed connection", async () => {
    const port = await freePort();
    const server = net.createServer((socket) => {
      socket.on("error", () => {});
      setTimeout(() => socket.destroy(), 150);
    });
    await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
    cleanups.push(() => server.close());
    const { socket } = await connectGuardedTcp({ host: "127.0.0.1", port, timeoutMs: 3000 });
    const reader = new SocketLineReader(socket);
    await expect(reader.readLine({ timeoutMs: 50 })).rejects.toThrow(/Timed out/);
    await expect(reader.readLine({ timeoutMs: 2000 })).rejects.toThrow(/closed/);
  });
});
