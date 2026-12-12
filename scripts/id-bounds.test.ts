import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { findUnboundedIdFields } from "../core/common/src/ids.ts";
import { contractProcedures, loadApiContracts } from "./lib/api-contracts.ts";

/**
 * Repo-wide guard: every id a caller can send (`id`, `fooId`, `ids`, `fooIds`)
 * to ANY plugin contract carries a maximum length, so a request cannot push an
 * unbounded string into a lookup, a log line or a cache key. Use
 * `ResourceIdSchema` from `@checkstack/common`.
 */
const { contracts, importErrors } = await loadApiContracts();

describe("every contract request id is bounded", () => {
  test("all contracts import", () => {
    expect(importErrors).toEqual([]);
  });

  for (const { pluginId, version, contract } of contracts) {
    for (const [name, def] of contractProcedures(contract)) {
      if (!def.inputSchema) continue;
      test(`${pluginId} v${version} ${name}`, () => {
        expect(
          findUnboundedIdFields({ schema: def.inputSchema as ZodType }),
        ).toEqual([]);
      });
    }
  }
});
