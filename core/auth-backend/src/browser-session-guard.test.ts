import { describe, expect, it } from "bun:test";
import { resolveLiveBrowserSession } from "./browser-session-guard";

const session = { session: { id: "s1" }, user: { id: "u1" } };

describe("resolveLiveBrowserSession", () => {
  it("returns a live session", async () => {
    const result = await resolveLiveBrowserSession({
      getSession: async () => session,
      isSessionRevoked: async () => false,
    });
    expect(result).toBe(session);
  });

  it("asks for the session without extending it", async () => {
    const asked: unknown[] = [];
    await resolveLiveBrowserSession({
      getSession: async (options) => {
        asked.push(options);
        return session;
      },
      isSessionRevoked: async () => false,
    });
    expect(asked).toEqual([{ query: { disableRefresh: true } }]);
  });

  it("rejects a revoked session still served from the cookie cache", async () => {
    const result = await resolveLiveBrowserSession({
      getSession: async () => session,
      isSessionRevoked: async (id) => id === "s1",
    });
    expect(result).toBeUndefined();
  });

  it("returns undefined when there is no session", async () => {
    const result = await resolveLiveBrowserSession({
      getSession: async () => null,
      isSessionRevoked: async () => false,
    });
    expect(result).toBeUndefined();
  });
});
