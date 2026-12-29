import { describe, it, expect } from "bun:test";
import { PreAuthRateLimiter, TooManyLookupsError } from "@checkstack/ingest-utils";
import { authenticateRequest } from "./authenticate";

describe("authenticateRequest", () => {
  it("lets a valid token through when its address is over the failure budget", async () => {
    const limiter = new PreAuthRateLimiter(1);
    const send = (token: string) =>
      authenticateRequest({
        request: new Request("http://x/api/metricstream/v1/metrics", {
          method: "POST",
          headers: {
            authorization: `Bearer ${token}`,
            "x-forwarded-for": "203.0.113.9",
          },
        }),
        auth: {
          verify: async (token) =>
            token === "ckms_good"
              ? { ok: true, resourceId: "s1", tokenId: "t1" }
              : { ok: false, reason: "unknown" },
        },
        preAuthLimiter: limiter,
      });
    expect(((await send("ckms_bad")) as Response).status).toBe(401);
    expect(((await send("ckms_bad")) as Response).status).toBe(429);
    expect(await send("ckms_good")).toEqual({ streamId: "s1", tokenId: "t1" });
  });

  it("asks the sender to come again when its token cannot be checked now", async () => {
    const limiter = new PreAuthRateLimiter(1);
    const response = await authenticateRequest({
      request: new Request("http://x/api/metricstream/v1/metrics", {
        method: "POST",
        headers: { authorization: "Bearer ckms_new" },
      }),
      auth: {
        verify: async () => {
          throw new TooManyLookupsError();
        },
      },
      preAuthLimiter: limiter,
    });
    expect((response as Response).status).toBe(429);
    expect((response as Response).headers.get("retry-after")).toBe("1");
    // It says nothing about the token, so nothing counts against the address.
    expect(limiter.trackedIps).toBe(0);
  });
});
