import { describe, expect, it } from "bun:test";
import { authContract } from "@checkstack/auth-common";
import { isServiceAllowedByScope } from "@checkstack/backend-api";
import { type ProcedureMetadata } from "@checkstack/common";
import { pluginMetadata } from "@checkstack/notification-common";

/**
 * notification-backend resolves every recipient via `AuthApi.getUserById`
 * before external delivery, `sendTransactional` and the channel test-send.
 * The router tests mock the RPC client, which bypasses the auth middleware's
 * `serviceScope` check - so this test pins the real contract allowlist.
 * Regression: PR #531 scoped `getUserById` without `notification`, failing
 * every external notification with "Service 'notification' is not allowed".
 */
describe("AuthApi service scope for notification-backend", () => {
  it("allows notification to call getUserById", () => {
    const meta = (
      authContract.getUserById as { "~orpc": { meta: ProcedureMetadata } }
    )["~orpc"].meta;

    expect(
      isServiceAllowedByScope({
        pluginId: pluginMetadata.pluginId,
        serviceScope: meta.serviceScope,
      }),
    ).toBe(true);
  });
});
