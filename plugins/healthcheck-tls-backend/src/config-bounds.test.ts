import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { TlsHealthCheckStrategy as StrategyTlsHealthCheckStrategy } from "./strategy";
import { CertificateCollector as CertificateCertificateCollector } from "./certificate-collector";

/** Every strategy and collector config schema of this plugin, by role. */
const schemas: Record<string, ZodType> = {
  strategy: new StrategyTlsHealthCheckStrategy().config.schema,
  certificate: new CertificateCertificateCollector().config.schema,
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

describe("TLS config bounds", () => {
  for (const [role, schema] of Object.entries(schemas)) {
    test(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }

  test("strategy: rejects a host longer than a DNS name", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h" },
      patch: { host: "x".repeat(254) },
    });
  });

  test("strategy: rejects a server name longer than a DNS name", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h" },
      patch: { servername: "x".repeat(254) },
    });
  });

  test("strategy: rejects more than ten years of expiry margin", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h" },
      patch: { minDaysUntilExpiry: 3651 },
    });
  });
});
