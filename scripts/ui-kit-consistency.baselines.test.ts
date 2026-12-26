import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { lowerBaseline } from "./ui-kit-consistency.logic";
import { readBaselines, writeBaselines } from "./ui-kit-consistency";

/**
 * `bun run ui-kit:update` lowers every baseline to the real counts. A package
 * that reaches ZERO must lose its baseline file (an empty `{}` file would keep
 * the allowlist directory alive and hide that the migration is done).
 */
describe("ui-kit baselines on disk", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "ui-kit-baselines-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("a zeroed package's baseline file is deleted, a lowered one is rewritten", () => {
    writeFileSync(path.join(dir, "gone-frontend.json"), JSON.stringify({ "raw-button": { "src/a.tsx": 2 } }));
    writeFileSync(path.join(dir, "kept-frontend.json"), JSON.stringify({ "raw-button": { "src/b.tsx": 3 } }));
    const baselines = readBaselines({ dir });
    const next = {
      "gone-frontend": lowerBaseline({ baseline: baselines["gone-frontend"] ?? {}, actual: {} }),
      "kept-frontend": lowerBaseline({
        baseline: baselines["kept-frontend"] ?? {},
        actual: { "raw-button": { "src/b.tsx": 1 } },
      }),
    };
    writeBaselines({ next, dir });
    expect(readdirSync(dir)).toEqual(["kept-frontend.json"]);
    expect(readBaselines({ dir })["kept-frontend"]).toEqual({ "raw-button": { "src/b.tsx": 1 } });
  });

  test("an empty baseline set removes every file and a missing directory reads as no baselines", () => {
    writeFileSync(path.join(dir, "a-frontend.json"), JSON.stringify({ "raw-pre": { "src/x.tsx": 1 } }));
    writeBaselines({ next: { "a-frontend": {} }, dir });
    expect(readdirSync(dir)).toEqual([]);
    rmSync(dir, { recursive: true });
    expect(existsSync(dir)).toBe(false);
    expect(readBaselines({ dir })).toEqual({});
  });
});
