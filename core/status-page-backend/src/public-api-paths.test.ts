import { describe, expect, it } from "bun:test";
import { statusPageAccess, statusPageContract } from "@checkstack/status-page-common";
import { PUBLIC_HOST_PROCEDURES, buildPublicHostApiPaths } from "./public-api-paths";

/**
 * What a custom domain answers. That the real host middleware and the real
 * router agree with this list, for every procedure, is
 * `scripts/custom-domain-procedures.test.ts`.
 */
describe("public-host API allow-list", () => {
  it("is every public procedure, and nothing else", () => {
    // Read this list when it changes: each entry is open to the internet.
    expect([...PUBLIC_HOST_PROCEDURES].toSorted()).toEqual([
      "getPublishedIncident",
      "getPublishedMaintenance",
      "getPublishedStatusPage",
      "resolvePublicMentions",
      "subscribeToStatusPage",
      "unsubscribeFromStatusPage",
      "verifyStatusPageSubscription",
    ]);
  });

  it("holds only procedures of the published page", () => {
    for (const [name, procedure] of Object.entries(statusPageContract)) {
      if (!PUBLIC_HOST_PROCEDURES.includes(name)) continue;
      // Unsubscribing is authorized by its token alone, so it stays possible
      // after public pages are switched off.
      expect(procedure["~orpc"].meta.access).toEqual(
        name === "unsubscribeFromStatusPage" ? [] : [statusPageAccess.published],
      );
    }
  });

  it("builds platform-shaped /api/<pluginId>/<procedure> paths", () => {
    expect(buildPublicHostApiPaths({ pluginId: "statuspage" })).toContain(
      "/api/statuspage/subscribeToStatusPage",
    );
  });
});
