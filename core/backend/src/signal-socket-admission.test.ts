import { describe, expect, it } from "bun:test";
import { AuthenticationUnavailableError } from "./plugin-manager/request-authentication";
import { admitSignalSocket } from "./signal-socket-admission";

const BASE_URL = "https://checkstack.example.com";

/** Ask for a socket and report the decision and how often the session was read. */
async function admit({
  origin,
  resolveUserId = async () => "user-1",
}: {
  origin?: string;
  resolveUserId?: () => Promise<string | undefined>;
}) {
  let sessionReads = 0;
  const admission = await admitSignalSocket({
    request: new Request("http://backend:3000/api/signals/ws", {
      headers: { host: "backend:3000", ...(origin === undefined ? {} : { origin }) },
    }),
    resolveCorsOrigin: async (candidate) => (candidate === BASE_URL ? candidate : null),
    resolveUserId: async () => {
      sessionReads += 1;
      return resolveUserId();
    },
  });
  return { admission, sessionReads };
}

describe("admitSignalSocket", () => {
  it("answers 403 to a page from another origin and never reads its session", async () => {
    for (const origin of ["https://other.example.net", "null"]) {
      const { admission, sessionReads } = await admit({ origin });
      expect(admission.admitted).toBe(false);
      if (!admission.admitted) expect(admission.response.status).toBe(403);
      expect(sessionReads).toBe(0);
    }
  });

  it("admits an allowed page and a client without an origin as their user", async () => {
    for (const origin of [BASE_URL, "http://backend:3000", undefined]) {
      const { admission } = await admit({ origin });
      expect(admission).toEqual({ admitted: true, userId: "user-1" });
    }
  });

  it("admits a guest", async () => {
    const { admission } = await admit({ origin: BASE_URL, resolveUserId: async () => undefined });
    expect(admission).toEqual({ admitted: true, userId: undefined });
  });

  it("answers 503 when the session could not be checked", async () => {
    const { admission } = await admit({
      origin: BASE_URL,
      resolveUserId: async () => {
        throw new AuthenticationUnavailableError({ cause: new Error("database down") });
      },
    });
    expect(admission.admitted).toBe(false);
    if (!admission.admitted) expect(admission.response.status).toBe(503);
  });

  it("passes any other error on", async () => {
    const failure = new Error("bug");
    await expect(
      admit({
        origin: BASE_URL,
        resolveUserId: async () => {
          throw failure;
        },
      }),
    ).rejects.toBe(failure);
  });
});
