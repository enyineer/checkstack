/**
 * The plugin of the lifecycle integration test is JavaScript in a string, so no
 * type check sees when the platform API it calls has changed. That lane runs
 * late and needs a database; this test runs the same source against fakes, so
 * an outdated call fails here, within a second and with its reason.
 */
import { afterAll, describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import type { BackendPlugin } from "@checkstack/backend-api";
import { createTestPlugin } from "@checkstack/test-utils-backend";
import { feedsPluginSource } from "./plugin-lifecycle.fixture";

// Imported from a package that has everything the plugin declares as a
// dependency; `.checkstack` is ignored by git.
const PARENT = path.resolve(import.meta.dir, "../../../healthcheck-backend/.checkstack");
fs.mkdirSync(PARENT, { recursive: true });
const DIR = fs.mkdtempSync(path.join(PARENT, "feeds-plugin-"));
afterAll(() => fs.rmSync(DIR, { recursive: true, force: true }));

describe("the plugin of the lifecycle test", () => {
  for (const [name, options] of [
    ["first version", {}],
    ["next version", { withNoteColumn: true, previousPluginIds: ["old-feeds"] }],
  ] as const) {
    it(`${name}: registers, starts and is accepted by the host`, async () => {
      const file = path.join(DIR, `${name.replace(" ", "-")}.js`);
      fs.writeFileSync(
        file,
        feedsPluginSource({ pluginId: "acme-feeds", version: "1.0.0", ...options }),
      );
      const { default: plugin } = (await import(file)) as { default: BackendPlugin };
      const t = createTestPlugin({ plugin, firstParty: false });
      // Holds the contract to the host's rules, as the host does after init.
      await t.boot();

      expect(t.contributions.map(({ extensionPoint }) => extensionPoint)).toEqual([
        "acme-absent.things",
        "healthcheck.strategy",
      ]);
      expect(t.routers).toHaveLength(1);
    });
  }
});
