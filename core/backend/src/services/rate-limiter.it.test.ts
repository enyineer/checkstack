/**
 * `coreServices.rateLimiter` on Postgres: a concurrent burst from two pods
 * (two pools on one schema) is capped EXACTLY at `max`, and plugins never
 * share counters. Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { RateLimiterService } from "@checkstack/backend-api";
import * as schema from "../schema";
import { createDrizzleVerificationStore } from "./verification-store";
import { createRateLimiterService } from "./rate-limiter";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);

describe.skipIf(!isIntegrationEnabled())("rate limiter (Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let podA: RateLimiterService;
  let podB: RateLimiterService;
  let otherPlugin: RateLimiterService;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    podA = createRateLimiterService({
      store: createDrizzleVerificationStore({ db: testDb.openPool().db }),
      pluginId: "healthcheck",
    });
    podB = createRateLimiterService({
      store: createDrizzleVerificationStore({ db: testDb.openPool().db }),
      pluginId: "healthcheck",
    });
    otherPlugin = createRateLimiterService({
      store: createDrizzleVerificationStore({ db: testDb.openPool().db }),
      pluginId: "notification",
    });
  });

  afterAll(async () => {
    await testDb.dispose();
  });

  it("caps a concurrent burst across two pods exactly at max", async () => {
    const key = `test-now:user:${crypto.randomUUID()}`;
    const take = (pod: RateLimiterService) =>
      pod.take({ key, max: 10, windowMs: 60_000 });
    const verdicts = await Promise.all(
      Array.from({ length: 30 }, (_, index) => take(index % 2 ? podA : podB)),
    );
    expect(verdicts.filter((verdict) => verdict.allowed)).toHaveLength(10);
    const refused = verdicts.find((verdict) => !verdict.allowed);
    expect(refused && !refused.allowed && refused.retryAfterMs).toBeGreaterThan(0);
  });

  it("namespaces keys per plugin", async () => {
    const key = `shared:${crypto.randomUUID()}`;
    expect(await podA.take({ key, max: 1, windowMs: 60_000 })).toEqual({
      allowed: true,
    });
    expect((await podB.take({ key, max: 1, windowMs: 60_000 })).allowed).toBe(
      false,
    );
    expect(await otherPlugin.take({ key, max: 1, windowMs: 60_000 })).toEqual({
      allowed: true,
    });
  });
});
