import { describe, expect, test } from "bun:test";
import type { ProcedureMetadata } from "@checkstack/common";
import { backstageContract } from "./rpc-contract";

/**
 * Who is in a team and whose notifications an account gets outlive the access
 * token that would have changed them, so only a signed-in person applies them.
 */
describe("interactive-only procedures", () => {
  test("are exactly these", () => {
    const procedures: Record<string, { "~orpc": { meta: ProcedureMetadata } }> = backstageContract;
    const declared = Object.entries(procedures)
      .filter(([, procedure]) => procedure["~orpc"].meta.interactiveOnly)
      .map(([name]) => name);
    expect(declared.toSorted()).toEqual(["applyTeamSync", "confirmIdentityMapping"]);
  });
});
