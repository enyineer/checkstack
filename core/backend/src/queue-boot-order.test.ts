import { describe, expect, it } from "bun:test";
import path from "node:path";

/**
 * Guard: the host reads which queue backend is active before it loads plugins.
 *
 * Plugins create their queues while they load. When the choice was read
 * afterwards, every one of those queues ran on the in-memory default after a
 * restart, on every pod, however the platform was configured. One instance
 * looks healthy like that, so nothing else catches it.
 */
describe("boot order", () => {
  it("loads the queue configuration before the plugins", async () => {
    const source = await Bun.file(path.join(import.meta.dir, "index.ts")).text();
    const configuration = source.indexOf("queueManager.loadConfiguration()");
    const plugins = source.indexOf("pluginManager.loadPlugins(");
    expect(configuration).toBeGreaterThan(-1);
    expect(plugins).toBeGreaterThan(-1);
    expect(configuration).toBeLessThan(plugins);
  });
});
