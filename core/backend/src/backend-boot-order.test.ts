import { describe, expect, it } from "bun:test";
import path from "node:path";

/**
 * Guard: the host reads which queue and cache backend is selected before it
 * loads plugins.
 *
 * Plugins create queues and cache values while they load. When the choice was
 * read afterwards, every one of those queues ran in memory after a restart, on
 * every pod, however the platform was configured, and what plugins cached or
 * invalidated was dropped. One instance looks healthy like that, so nothing
 * else catches it.
 */
describe("boot order", () => {
  for (const call of [
    "queueManager.loadConfiguration()",
    "cacheManager.loadSelection()",
  ]) {
    it(`${call} runs before the plugins load`, async () => {
      const source = await Bun.file(path.join(import.meta.dir, "index.ts")).text();
      const selection = source.indexOf(`await ${call}`);
      const plugins = source.indexOf("await pluginManager.loadPlugins(");
      expect(selection).toBeGreaterThan(-1);
      expect(plugins).toBeGreaterThan(-1);
      expect(selection).toBeLessThan(plugins);
    });
  }

  it("the cache backend serves before the first afterPluginsReady", async () => {
    const source = await Bun.file(path.join(import.meta.dir, "index.ts")).text();
    expect(source).toMatch(
      /onPluginsInitialized: async \(\) => \{[^}]*cacheManager\.loadConfiguration\(\)/,
    );
  });

  // The same mistake in a new place: a host manager that picks up a stored
  // choice of backend only once the plugins are running.
  it("no other backend choice is loaded after the plugins", async () => {
    const source = await Bun.file(path.join(import.meta.dir, "index.ts")).text();
    const after = source.slice(source.indexOf("onPluginsInitialized: async"));
    const calls = [...after.matchAll(/\b(\w+)\.load(?:Configuration|Selection)\(/g)];
    // The cache manager's second step: every backend had its chance to register.
    expect(calls.map((call) => call[0])).toEqual(["cacheManager.loadConfiguration("]);
  });
});
