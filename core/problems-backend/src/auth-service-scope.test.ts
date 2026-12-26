import { describe, expect, it } from "bun:test";
import { authContract } from "@checkstack/auth-common";
import { isServiceAllowedByScope } from "@checkstack/backend-api";
import { type ProcedureMetadata } from "@checkstack/common";

/**
 * problems-backend resolves the name of a responder (and checks that a new
 * responder exists) with `AuthApi.getUserById`. Mocked RPC clients bypass the
 * auth middleware's `serviceScope` check, so this pins the real allowlist:
 * without `problems` on it every `setProblemResponder` failed with a 403
 * "Service 'problems' is not allowed to call this endpoint" (found in the
 * paging end-to-end test), which on-call swallowed as a failed side effect.
 */
describe("AuthApi service scope for problems-backend and oncall-backend", () => {
  for (const pluginId of ["problems", "oncall"]) {
    it(`allows ${pluginId} to call getUserById`, () => {
      const meta = (
        authContract.getUserById as { "~orpc": { meta: ProcedureMetadata } }
      )["~orpc"].meta;
      expect(
        isServiceAllowedByScope({ pluginId, serviceScope: meta.serviceScope }),
      ).toBe(true);
    });
  }
});
