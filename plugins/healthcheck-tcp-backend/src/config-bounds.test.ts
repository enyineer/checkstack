import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { TcpHealthCheckStrategy as StrategyTcpHealthCheckStrategy } from "./strategy";
import { BannerCollector as BannerBannerCollector } from "./banner-collector";

/** Every strategy and collector config schema of this plugin, by role. */
const schemas: Record<string, ZodType> = {
  strategy: new StrategyTcpHealthCheckStrategy().config.schema,
  banner: new BannerBannerCollector().config.schema,
};

/** `patch` must be rejected on top of a `base` that is itself valid. */
function expectRejected({
  role,
  base,
  patch,
}: {
  role: string;
  base: Record<string, unknown>;
  patch: Record<string, unknown>;
}): void {
  const schema = schemas[role];
  if (!schema) throw new Error(`unknown role ${role}`);
  expect(schema.safeParse(base).success).toBe(true);
  expect(schema.safeParse({ ...base, ...patch }).success).toBe(false);
}

describe("TCP config bounds", () => {
  for (const [role, schema] of Object.entries(schemas)) {
    test(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }

  test("strategy: rejects a host longer than a DNS name", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", port: 80 },
      patch: { host: "x".repeat(254) },
    });
  });

  test("strategy: rejects a port above 65535", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", port: 80 },
      patch: { port: 65536 },
    });
  });

  test("strategy: rejects a timeout above ten minutes", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", port: 80 },
      patch: { timeout: 600_001 },
    });
  });

  test("banner: rejects a banner timeout above ten minutes", () => {
    expectRejected({
      role: "banner",
      base: {},
      patch: { timeout: 600_001 },
    });
  });
});
