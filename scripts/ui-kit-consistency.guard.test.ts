import { describe, expect, test } from "bun:test";
import { checkTree, readBaselines, scanTree } from "./ui-kit-consistency";

/**
 * UI-kit consistency guard (ratchet). Frontend code uses the shared
 * `@checkstack/ui` components instead of hand-rolled equivalents. Violations
 * that predate a rule live in `scripts/ui-kit-allowlist/<package>.json` and may
 * only go DOWN: a raised count, a new file or a stale (too high) baseline fails.
 *
 *   - Fix a violation, then run `bun run ui-kit:update` to lower the baseline.
 *   - A genuinely raw spot gets `// ui-kit-allow: <rule> <reason>` on its line
 *     (or the line above) instead of a baseline entry.
 *   - Rule table, replacements and the baseline mechanics:
 *     `scripts/ui-kit-consistency.logic.ts` and
 *     `docs/src/content/docs/developer-guide/frontend/ui-kit.md`.
 */
describe("ui-kit consistency", () => {
  const scan = scanTree();
  const baselines = readBaselines();

  test("every ui-kit-allow comment names a known rule and gives a reason", () => {
    expect(scan.allowProblems).toEqual([]);
  });

  test("no frontend file exceeds its ratchet baseline, and no baseline is stale", () => {
    const { messages } = checkTree({ scan, baselines });
    expect(messages).toEqual([]);
  });
});
