import { expect, it } from "bun:test";
import { PEER_IP_HEADER, stampPeerIp } from "./peer-ip";

it("replaces what a client sent with the address of the connection", async () => {
  using server = Bun.serve({
    port: 0,
    fetch: (req, self) => {
      stampPeerIp({ headers: req.headers, peerIp: self.requestIP(req)?.address });
      return new Response(req.headers.get(PEER_IP_HEADER));
    },
  });
  const response = await fetch(server.url, { headers: { [PEER_IP_HEADER]: "203.0.113.9" } });
  expect(["127.0.0.1", "::1", "::ffff:127.0.0.1"]).toContain(await response.text());
});

it("drops the header when the address is unknown", () => {
  const headers = new Headers({ [PEER_IP_HEADER]: "203.0.113.9" });
  stampPeerIp({ headers, peerIp: undefined });
  expect(headers.has(PEER_IP_HEADER)).toBe(false);
});
