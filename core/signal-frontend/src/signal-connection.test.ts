import { describe, expect, it } from "bun:test";
import { openSignalConnection } from "./signal-connection";

/**
 * A stand-in for the browser WebSocket: an EventTarget whose handshake the test
 * finishes by hand. `close()` while CONNECTING behaves like the browser does
 * (an `error` event, then `close`), which is what logged "WebSocket is closed
 * before the connection is established" on every page load.
 */
class FakeSocket extends EventTarget {
  readyState = 0;
  closeCalls: number[] = [];
  constructor(readonly url: string) {
    super();
  }
  finishHandshake() {
    this.readyState = 1;
    this.dispatchEvent(new Event("open"));
  }
  close(code = 1005) {
    this.closeCalls.push(code);
    if (this.readyState === 0) this.dispatchEvent(new Event("error"));
    this.readyState = 3;
    this.dispatchEvent(Object.assign(new Event("close"), { code }));
  }
  serverClose(code: number) {
    this.readyState = 3;
    this.dispatchEvent(Object.assign(new Event("close"), { code }));
  }
  receive(data: string) {
    this.dispatchEvent(Object.assign(new Event("message"), { data }));
  }
}

function harness() {
  const sockets: FakeSocket[] = [];
  const errors: unknown[][] = [];
  const connected: boolean[] = [];
  const messages: unknown[] = [];
  const reconnected: number[] = [];
  const open = () =>
    openSignalConnection({
      url: "ws://backend/api/signals/ws",
      createSocket: (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket as unknown as WebSocket;
      },
      onConnectedChange: (value) => void connected.push(value),
      onReconnected: () => void reconnected.push(sockets.length),
      onMessage: (message) => void messages.push(message),
      logger: { error: (...args: unknown[]) => void errors.push(args) },
      random: () => 0,
    });
  return { sockets, errors, connected, messages, reconnected, open };
}

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

describe("openSignalConnection", () => {
  it("reports every connection after an interruption, not the first one", async () => {
    const h = harness();
    const connection = h.open();
    await tick();
    h.sockets[0].finishHandshake();
    expect(h.reconnected).toEqual([]);
    h.sockets[0].serverClose(1001);
    await tick(20);
    expect(h.reconnected).toEqual([]);
    h.sockets[1].finishHandshake();
    expect(h.reconnected).toEqual([2]);
    connection.dispose();
  });

  it("reports the first connection when an earlier attempt failed", async () => {
    const h = harness();
    const connection = h.open();
    await tick();
    h.sockets[0].serverClose(1001);
    await tick(20);
    h.sockets[1].finishHandshake();
    expect(h.reconnected).toEqual([2]);
    connection.dispose();
  });

  it("opens no socket when disposed in the same task (StrictMode's mount, unmount, mount)", async () => {
    const h = harness();
    const first = h.open();
    first.dispose();
    const second = h.open();
    await tick();
    expect(h.sockets).toHaveLength(1);
    h.sockets[0].finishHandshake();
    expect(h.connected).toEqual([true]);
    expect(h.errors).toEqual([]);
    second.dispose();
  });

  it("closes a socket disposed mid-handshake once it opens, without an error or a reconnect", async () => {
    const h = harness();
    const connection = h.open();
    await tick();
    connection.dispose();
    const [socket] = h.sockets;
    expect(socket.closeCalls).toEqual([]);
    socket.finishHandshake();
    expect(socket.closeCalls).toEqual([1000]);
    await tick(20);
    expect(h.sockets).toHaveLength(1);
    expect(h.errors).toEqual([]);
    expect(h.connected).toEqual([]);
  });

  it("closes an open socket on dispose and does not reconnect", async () => {
    const h = harness();
    const connection = h.open();
    await tick();
    h.sockets[0].finishHandshake();
    connection.dispose();
    expect(h.sockets[0].closeCalls).toEqual([1000]);
    await tick(20);
    expect(h.sockets).toHaveLength(1);
  });

  it("reconnects after the server goes away and logs a real socket error", async () => {
    const h = harness();
    const connection = h.open();
    await tick();
    h.sockets[0].finishHandshake();
    h.sockets[0].dispatchEvent(new Event("error"));
    h.sockets[0].serverClose(1001);
    expect(h.connected).toEqual([true, false]);
    await tick(5);
    expect(h.sockets).toHaveLength(2);
    expect(h.errors).toHaveLength(1);
    connection.dispose();
  });

  it("hands parsed messages over", async () => {
    const h = harness();
    const connection = h.open();
    await tick();
    h.sockets[0].finishHandshake();
    h.sockets[0].receive(JSON.stringify({ type: "pong" }));
    h.sockets[0].receive("not json");
    expect(h.messages).toEqual([{ type: "pong" }]);
    expect(h.errors).toHaveLength(1);
    connection.dispose();
  });
});
