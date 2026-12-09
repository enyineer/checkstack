import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { findUnboundedIdFields } from "@checkstack/common";
import { maintenanceContract } from "./rpc-contract";

/**
 * Every id a caller can send (`id`, `fooId`, `ids`, `fooIds`) carries a maximum
 * length, so a request cannot push an unbounded string into a lookup, a log
 * line or a cache key. Use `ResourceIdSchema` from `@checkstack/common`.
 */
describe("maintenance request ids are bounded", () => {
  for (const [name, procedure] of Object.entries(maintenanceContract)) {
    const orpc = (procedure as unknown as Record<string, unknown>)["~orpc"] as
      | { inputSchema?: ZodType }
      | undefined;
    if (!orpc?.inputSchema) continue;
    const schema = orpc.inputSchema;
    test(`${name} bounds every id field`, () => {
      expect(findUnboundedIdFields({ schema })).toEqual([]);
    });
  }
});
