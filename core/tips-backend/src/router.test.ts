import { describe, it, expect, mock } from "bun:test";
import {
  callRouter,
  callRouterError,
  createMockDb,
  createTestPlugin,
  userPrincipal,
  anonymousPrincipal,
} from "@checkstack/test-utils-backend";
import tipsBackend from "./index";
import type { createTipsRouter } from "./router";

/** The plugin's real router, built by its own `init` against a mock database. */
async function setup() {
  const db = createMockDb();
  const t = createTestPlugin({ plugin: tipsBackend, database: db });
  await t.init();
  return { db, router: t.routerAt<ReturnType<typeof createTipsRouter>>() };
}

/** Tips are personal state: a signed-in user with no rules at all. */
const signedIn = userPrincipal({ id: "test-user-123" });

describe("Tips Router", () => {
  describe("listDismissed", () => {
    it("returns the dismissed tips for the current user", async () => {
      const { db, router } = await setup();
      const dismissedAt = new Date("2026-05-04T00:00:00Z");
      const rows = [
        { tipId: "catalog.systems.create", dismissedAt },
        { tipId: "healthcheck.results.filter", dismissedAt },
      ];
      db.select.mockReturnValueOnce({
        from: mock(() => ({ where: mock(() => Promise.resolve(rows)) })),
      } as never);

      const result = await callRouter({
        procedure: router.listDismissed,
        input: undefined,
        as: signedIn,
      });

      expect(result.dismissed).toHaveLength(2);
      expect(result.dismissed[0]?.tipId).toBe("catalog.systems.create");
    });

    it("returns an empty array when the user has not dismissed anything", async () => {
      const { db, router } = await setup();
      db.select.mockReturnValueOnce({
        from: mock(() => ({ where: mock(() => Promise.resolve([])) })),
      } as never);

      const result = await callRouter({
        procedure: router.listDismissed,
        input: undefined,
        as: signedIn,
      });

      expect(result.dismissed).toEqual([]);
    });

    it("requires authentication", async () => {
      const { router } = await setup();

      const error = await callRouterError({
        procedure: router.listDismissed,
        input: undefined,
        as: anonymousPrincipal(),
      });

      expect(error.message).toContain("Authentication required");
    });
  });

  describe("dismiss", () => {
    it("inserts a dismissal idempotently", async () => {
      const { db, router } = await setup();

      await callRouter({
        procedure: router.dismiss,
        input: { tipId: "catalog.systems.create" },
        as: signedIn,
      });

      expect(db.insert).toHaveBeenCalled();
    });

    it("rejects malformed tip IDs at the contract layer", async () => {
      const { router } = await setup();

      await callRouterError({
        procedure: router.dismiss,
        input: { tipId: "has spaces and !!! illegal chars" },
        as: signedIn,
      });
    });

    it("requires authentication", async () => {
      const { router } = await setup();

      const error = await callRouterError({
        procedure: router.dismiss,
        input: { tipId: "catalog.systems.create" },
        as: anonymousPrincipal(),
      });

      expect(error.message).toContain("Authentication required");
    });
  });

  describe("reset", () => {
    it("deletes a specific subset of dismissals when tipIds are provided", async () => {
      const { db, router } = await setup();

      await callRouter({
        procedure: router.reset,
        input: { tipIds: ["catalog.systems.create"] },
        as: signedIn,
      });

      expect(db.delete).toHaveBeenCalled();
    });

    it("clears every dismissal when tipIds is omitted", async () => {
      const { db, router } = await setup();

      await callRouter({ procedure: router.reset, input: {}, as: signedIn });

      expect(db.delete).toHaveBeenCalled();
    });

    it("requires authentication", async () => {
      const { router } = await setup();

      const error = await callRouterError({
        procedure: router.reset,
        input: {},
        as: anonymousPrincipal(),
      });

      expect(error.message).toContain("Authentication required");
    });
  });
});
