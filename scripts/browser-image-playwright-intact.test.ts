/**
 * Guard: the browser images keep Playwright's own `test` folders.
 *
 * The production-deps stage deletes every `test` / `tests` / `examples` folder
 * inside node_modules (benchmark manifests there produce false vulnerability
 * findings). Playwright's `lib/mcp/test/` is CODE its index requires
 * (`./mcp/test/browserBackend`), so deleting it makes every browser run fail
 * with "Cannot find module" - found by running the editor against the real
 * image. Any image that strips such folders AND ships Playwright must skip it.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dir, "..");

describe("browser images keep Playwright intact", () => {
  for (const file of ["Dockerfile.browser", "Dockerfile.satellite.browser"]) {
    it(`${file}: a node_modules test-folder strip skips playwright`, () => {
      const text = readFileSync(path.join(ROOT, file), "utf8").replaceAll("\\\n", " ");
      const strips = text.split("\n").filter((line) => /find node_modules\b/.test(line) && /-name test\b/.test(line));
      for (const strip of strips) {
        expect(strip).toMatch(/-path '\*\/playwright@\*'/);
        expect(strip).toMatch(/-path '\*\/playwright-core@\*'/);
      }
    });
  }
});
