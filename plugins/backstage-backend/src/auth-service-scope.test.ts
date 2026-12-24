import { describe, expect, it } from "bun:test";
import { authContract } from "@checkstack/auth-common";
import { isServiceAllowedByScope } from "@checkstack/backend-api";
import { type ProcedureMetadata } from "@checkstack/common";
import { pluginMetadata } from "@checkstack/backstage-common";

import { buildIdentityAuth } from "./index";

/**
 * The `backstage` service must be on the `listUserIdentityFacts` allowlist.
 *
 * The identity mapping reads the Checkstack side through
 * `auth.listUserIdentityFacts` as a SERVICE; the auth middleware refuses any
 * service whose plugin id is not on the procedure's `serviceScope` allowlist
 * (`core/backend-api/src/rpc.ts`). The router tests mock the RPC client and so
 * bypass that middleware, which is why this pins the REAL contract allowlist.
 * Regression: before the fix the `backstage` service was refused, the refusal
 * was swallowed as "no accounts", and the whole decision-10 feature silently
 * matched nothing.
 */
describe("AuthApi service scope for backstage-backend", () => {
  it("allows backstage to call listUserIdentityFacts", () => {
    const meta = (
      authContract.listUserIdentityFacts as { "~orpc": { meta: ProcedureMetadata } }
    )["~orpc"].meta;

    expect(
      isServiceAllowedByScope({
        pluginId: pluginMetadata.pluginId,
        serviceScope: meta.serviceScope,
      }),
    ).toBe(true);
  });

  it("never swallows a scope refusal as 'no accounts'", async () => {
    const auth = {
      listUserIdentityFacts: async () => {
        throw new Error("Service 'backstage' is not allowed to call this endpoint");
      },
    } as unknown as Parameters<typeof buildIdentityAuth>[0];

    await expect(buildIdentityAuth(auth).listAccountKeys("ldap")).rejects.toThrow(
      "not allowed",
    );
  });

  it("returns the Checkstack account keys for a provider", async () => {
    const auth = {
      listUserIdentityFacts: async () => ({
        users: [
          {
            id: "u1",
            name: "Jane",
            email: "jane@acme.dev",
            emailIsPlaceholder: false,
            accountId: "uid=jane,ou=people,dc=acme",
          },
          {
            id: "u3",
            name: "Bob",
            email: "u3@placeholder.invalid",
            emailIsPlaceholder: true,
            accountId: "uid=bob,ou=people,dc=acme",
          },
          { id: "u2", name: "Ada", email: "ada@acme.dev", emailIsPlaceholder: false },
        ],
        nextAfterId: undefined,
      }),
    } as unknown as Parameters<typeof buildIdentityAuth>[0];

    await expect(buildIdentityAuth(auth).listAccountKeys("ldap")).resolves.toEqual([
      { userId: "u1", key: "uid=jane,ou=people,dc=acme", name: "Jane", email: "jane@acme.dev" },
      // A made-up address is not shown as one.
      { userId: "u3", key: "uid=bob,ou=people,dc=acme", name: "Bob" },
    ]);
  });
});
