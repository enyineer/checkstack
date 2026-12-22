import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { BUILTIN_PLUGIN_IDS } from "../core/scripts/src/generated/builtin-plugin-ids";
import { collectBuiltinPluginIds } from "./generate-builtin-plugin-ids";

/**
 * Guard: a plugin id belongs to one package, and the ids of the platform are
 * known everywhere an outside plugin is checked. Otherwise a third-party
 * plugin named `healthcheck` replaces the built-in one and its uninstall drops
 * the built-in schema.
 */
const ROOT = path.join(import.meta.dir, "..");

describe("built-in plugin ids", () => {
  it("lists every id a platform package declares", async () => {
    expect([...BUILTIN_PLUGIN_IDS]).toEqual(await collectBuiltinPluginIds());
    expect(BUILTIN_PLUGIN_IDS).toContain("healthcheck");
    expect(BUILTIN_PLUGIN_IDS).toContain("settings");
  });

  it("finds ids only where the generator looks: in plugin-metadata.ts", () => {
    const elsewhere = [
      ...new Glob("{core,plugins}/*/src/**/*.{ts,tsx}").scanSync({ cwd: ROOT }),
    ].filter(
      (file) =>
        !/node_modules|\.test\.|test-utils|\/testing\/|\/generated\/|plugin-metadata\.ts$|\/templates\//.test(file) &&
        !file.startsWith("core/scripts/") &&
        /^export const \w+ = definePluginMetadata\(/m.test(
          readFileSync(path.join(ROOT, file), "utf8"),
        ),
    );
    expect(elsewhere).toEqual([]);
  });
});
