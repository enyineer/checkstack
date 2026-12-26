import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { CpuCollector as CpuCpuCollector } from "./collectors/cpu";
import { MemoryCollector as MemoryMemoryCollector } from "./collectors/memory";
import { DiskCollector as DiskDiskCollector } from "./collectors/disk";

/** Every strategy and collector config schema of this plugin, by role. */
const schemas: Record<string, ZodType> = {
  cpu: new CpuCpuCollector().config.schema,
  memory: new MemoryMemoryCollector().config.schema,
  disk: new DiskDiskCollector().config.schema,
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

describe("hardware config bounds", () => {
  for (const [role, schema] of Object.entries(schemas)) {
    test(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }

  test("disk: rejects a mount point above 1024 characters", () => {
    expectRejected({
      role: "disk",
      base: { mountPoint: "/" },
      patch: { mountPoint: "a".repeat(1025) },
    });
  });

  test("disk: rejects an empty mount point", () => {
    expectRejected({
      role: "disk",
      base: { mountPoint: "/" },
      patch: { mountPoint: "" },
    });
  });
});
