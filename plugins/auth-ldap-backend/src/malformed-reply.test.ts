import { afterAll, beforeAll, expect, it } from "bun:test";
import net from "node:net";
import { testLdapConfig } from "./test-connection";

/**
 * A directory that answers a search with an entry whose attribute claims more
 * bytes than the message holds. The connection test uses the same LDAP client
 * as the sign-in.
 */
const BROKEN_ENTRY =
  "302a02010064250404636e3d61301d300d0402636e310704017604026262300c04026d61317f04046140622e";
/** Where the message id stands, in the entry above and in a short request. */
const MESSAGE_ID_AT = 4;

let server: net.Server;
let port = 0;

beforeAll(async () => {
  server = net.createServer((socket) => {
    socket.on("error", () => {});
    socket.once("data", (request: Buffer) => {
      const reply = Buffer.from(BROKEN_ENTRY, "hex");
      reply[MESSAGE_ID_AT] = request[MESSAGE_ID_AT] ?? 0;
      socket.write(reply);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address && typeof address === "object") port = address.port;
});

afterAll(() => {
  server.close();
});

it("fails on a malformed entry instead of reading it forever", async () => {
  const outcome = await testLdapConfig({
    config: {
      url: `ldap://127.0.0.1:${port}`,
      baseDN: "ou=people",
      searchFilter: "(uid={0})",
      // Far longer than the test may take: the reply itself must be refused.
      timeout: 60_000,
      tlsOptions: { rejectUnauthorized: true },
    },
  });
  expect(outcome.ok).toBe(false);
  expect(outcome.details).toContain("past the end");
});
