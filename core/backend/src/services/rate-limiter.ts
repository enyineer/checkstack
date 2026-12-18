import { RATE_LIMIT_MAX_WINDOW_MS } from "@checkstack/backend-api/host";
import {
  type RateLimiterService,
  type RateLimitVerdict,
} from "@checkstack/backend-api";
import { z } from "zod";
import type { VerificationStore } from "./verification-service";

const TakeInputSchema = z.object({
  key: z.string().min(1).max(400),
  max: z.number().int().min(1),
  windowMs: z.number().int().min(1).max(RATE_LIMIT_MAX_WINDOW_MS),
});

/**
 * `coreServices.rateLimiter` for one plugin. Reuses the verification store's
 * atomic `takeIssueQuota` (one Postgres upsert under the row lock, in the
 * `verification_rate_limits` table), so concurrent takes on N pods count
 * exactly; the verification sweep removes ended windows hourly, which is why
 * a window is at most {@link RATE_LIMIT_MAX_WINDOW_MS}. Keys are prefixed with
 * `rate:<pluginId>:`, so a plugin can never touch another plugin's (or the
 * verification service's `issue:*`) counters.
 */
export function createRateLimiterService({
  store,
  pluginId,
  now = () => new Date(),
}: {
  store: Pick<VerificationStore, "takeIssueQuota">;
  pluginId: string;
  now?: () => Date;
}): RateLimiterService {
  return {
    async take(rawInput): Promise<RateLimitVerdict> {
      const input = TakeInputSchema.parse(rawInput);
      return store.takeIssueQuota({
        limits: [{ key: `rate:${pluginId}:${input.key}`, max: input.max }],
        now: now(),
        windowMs: input.windowMs,
      });
    },
  };
}
