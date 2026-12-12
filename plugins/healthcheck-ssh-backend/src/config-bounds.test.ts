import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { SshHealthCheckStrategy as StrategySshHealthCheckStrategy } from "./strategy";
import { CommandCollector as CommandCommandCollector } from "./command-collector";

/** Every strategy and collector config schema of this plugin, by role. */
const schemas: Record<string, ZodType> = {
  strategy: new StrategySshHealthCheckStrategy().config.schema,
  command: new CommandCommandCollector().config.schema,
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

describe("SSH config bounds", () => {
  for (const [role, schema] of Object.entries(schemas)) {
    test(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }

  test("strategy: rejects a host longer than a DNS name", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", username: "u" },
      patch: { host: "x".repeat(254) },
    });
  });

  test("strategy: rejects a username above 255 characters", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", username: "u" },
      patch: { username: "x".repeat(256) },
    });
  });

  test("strategy: rejects a password above 1024 characters", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", username: "u" },
      patch: { password: "x".repeat(1025) },
    });
  });

  test("strategy: rejects a private key above 65536 characters", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", username: "u" },
      patch: { privateKey: "x".repeat(65537) },
    });
  });

  test("strategy: rejects a fingerprint above 255 characters", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", username: "u" },
      patch: { hostKeyFingerprint: "x".repeat(256) },
    });
  });

  test("command: rejects a command above 10000 characters", () => {
    expectRejected({
      role: "command",
      base: { command: "uptime" },
      patch: { command: "x".repeat(10001) },
    });
  });
});
