import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * `@checkstack/common` publishes an icon-name type derived from lucide-react's
 * icon list. A caret range lets a consumer outside the monorepo (an external
 * plugin, installed without our lockfile) resolve a newer lucide that renamed
 * or dropped icons, and then common's own route/settings icons fail to
 * typecheck there. The version must therefore be pinned exactly.
 */
describe("@checkstack/common pins lucide-react exactly", () => {
  it("uses an exact version, not a range", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(import.meta.dir, "..", "core", "common", "package.json"), "utf8"),
    ) as { dependencies?: Record<string, string> };
    const range = pkg.dependencies?.["lucide-react"];
    expect(range).toBeDefined();
    expect(range).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
