import { describe, expect, it, spyOn } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { WEBEX_RESOLVERS, webexProvider } from "./provider";

describe("Webex room picker", () => {
  it("says why the rooms could not be listed instead of returning none", async () => {
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation((async () =>
      new Response("", { status: 401 })) as unknown as typeof fetch);
    try {
      await expect(
        webexProvider.getConnectionOptions!({
          resolverName: WEBEX_RESOLVERS.ROOM_OPTIONS,
          connectionId: "c1",
          context: {},
          logger: createMockLogger(),
          getConnectionWithCredentials: async () => ({
            id: "c1",
            providerId: "integration-webex.webex",
            name: "Bot",
            config: { botToken: "token" },
            createdAt: new Date(0),
            updatedAt: new Date(0),
          }),
        }),
      ).rejects.toThrow("401");
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
