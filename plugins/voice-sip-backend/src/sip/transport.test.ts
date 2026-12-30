import { afterEach, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:net";
import { openTransport, type SipTransport } from "./transport";

const response = (status: number) =>
  `SIP/2.0 ${status} Test\r\nCSeq: 1 OPTIONS\r\nContent-Length: 0\r\n\r\n`;

let server: Server | undefined;
let transport: SipTransport | undefined;
afterEach(() => {
  transport?.close();
  server?.close();
});

describe("SIP over TCP", () => {
  test("a message whose handling throws does not affect the ones after it", async () => {
    server = createServer((socket) => {
      socket.on("error", () => {});
      socket.write(response(401) + response(200));
    });
    const listening = Promise.withResolvers<void>();
    server.listen(0, "127.0.0.1", listening.resolve);
    await listening.promise;
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");

    const seen: number[] = [];
    const last = Promise.withResolvers<void>();
    transport = await openTransport({
      kind: "tcp",
      address: "127.0.0.1",
      family: 4,
      port: address.port,
      onMessage: ({ message }) => {
        if (message.kind !== "response") return;
        seen.push(message.status);
        if (message.status === 401) throw new Error("cannot be handled");
        last.resolve();
      },
    });
    await last.promise;
    expect(seen).toEqual([401, 200]);
  });
});
