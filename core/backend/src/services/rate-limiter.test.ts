import { RATE_LIMIT_MAX_WINDOW_MS } from "@checkstack/backend-api/host";
import { describe, expect, it } from "bun:test";

import { createRateLimiterService } from "./rate-limiter";
import { createMemoryVerificationStore } from "./verification-service";

describe("createRateLimiterService", () => {
  it("counts through the verification store's atomic quota under a plugin-scoped key", async () => {
    const store = createMemoryVerificationStore();
    const limiter = createRateLimiterService({ store, pluginId: "healthcheck" });
    const verdicts = await Promise.all(
      Array.from({ length: 5 }, () =>
        limiter.take({ key: "k", max: 3, windowMs: 60_000 }),
      ),
    );
    expect(verdicts.filter((verdict) => verdict.allowed)).toHaveLength(3);
    expect([...store.rateWindows.keys()]).toEqual(["rate:healthcheck:k"]);
  });

  it("refuses a window longer than the hourly sweep keeps and a zero max", async () => {
    const limiter = createRateLimiterService({
      store: createMemoryVerificationStore(),
      pluginId: "p",
    });
    await expect(
      limiter.take({ key: "k", max: 1, windowMs: RATE_LIMIT_MAX_WINDOW_MS + 1 }),
    ).rejects.toThrow();
    await expect(
      limiter.take({ key: "k", max: 0, windowMs: 1000 }),
    ).rejects.toThrow();
  });
});
