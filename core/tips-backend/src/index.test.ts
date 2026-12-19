import { describe, it, expect } from "bun:test";
import {
  createMockDb,
  createTestPlugin,
} from "@checkstack/test-utils-backend";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend-api";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { tipsContract } from "@checkstack/tips-common";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import tipsBackend from "./index";

describe("tips-backend plugin", () => {
  it("offers the tour chapter extension point from register()", () => {
    const t = createTestPlugin({ plugin: tipsBackend });

    expect(t.ownedExtensionPoints).toEqual([tourChapterExtensionPoint.id]);
    expect(t.initDeclaration?.hasSchema).toBe(true);
  });

  it("registers its router and contributes guidance and a search section in init", async () => {
    const t = createTestPlugin({ plugin: tipsBackend });

    await t.init();

    expect(t.routers.map((router) => router.contract)).toEqual([tipsContract]);
    expect(t.contributionsTo(aiGuidanceExtensionPoint).length).toBeGreaterThan(0);
    expect(t.contributionsTo(searchProviderExtensionPoint)).toHaveLength(1);
  });

  it("cleans up a deleted user's dismissals", async () => {
    const db = createMockDb();
    const t = createTestPlugin({ plugin: tipsBackend, database: db });
    await t.boot();

    await t.deleteUser({ userId: "gone" });

    // The dismissal rows and the tour state both go.
    expect(db.delete).toHaveBeenCalled();
  });
});
