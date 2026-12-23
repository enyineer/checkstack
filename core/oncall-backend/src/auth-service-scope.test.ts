import { describe, expect, it } from "bun:test";
import { authContract } from "@checkstack/auth-common";
import { isServiceAllowedByScope } from "@checkstack/backend-api";
import { type ProcedureMetadata } from "@checkstack/common";

/**
 * oncall-backend reads the auth plugin as a SERVICE: `listUserIdentityFacts`
 * (the verified-email index that maps external schedule people) and
 * `getUserById`. A mocked RPC client bypasses the auth middleware's
 * `serviceScope` check, so this pins the real allowlist on the contract: drop
 * `oncall` from it and external people silently stop matching in production
 * (403 "Service 'oncall' is not allowed to call this endpoint").
 */
const scopeOf = (procedure: unknown) =>
  (procedure as { "~orpc": { meta: ProcedureMetadata } })["~orpc"].meta
    .serviceScope;

describe("AuthApi service scope for oncall-backend", () => {
  for (const name of ["listUserIdentityFacts", "getUserById"] as const) {
    it(`allows oncall to call ${name}`, () => {
      expect(
        isServiceAllowedByScope({
          pluginId: "oncall",
          serviceScope: scopeOf(authContract[name]),
        }),
      ).toBe(true);
    });
    it(`still refuses an unrelated plugin on ${name}`, () => {
      expect(
        isServiceAllowedByScope({
          pluginId: "some-other-plugin",
          serviceScope: scopeOf(authContract[name]),
        }),
      ).toBe(false);
    });
  }
});
