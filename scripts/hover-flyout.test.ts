/**
 * Guard: hover/focus flyout menus use `HoverFlyout` from `@checkstack/ui`,
 * never the hand-written `group-hover:flex` + `group-focus-within:flex` CSS.
 * That CSS can never close after a click (the pointer still hovers it and
 * focus stays on the link), so the rail's submenus stayed open over the page.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");
const HAND_WRITTEN = /group-focus-within:(?:flex|block|grid)/;
const OWNER = "core/ui/src/components/HoverFlyout.tsx";

describe("flyout menus use HoverFlyout", () => {
  it("finds no hand-written focus-within flyout outside HoverFlyout", () => {
    const offenders = [
      ...new Glob("{core,plugins}/*/src/**/*.tsx").scanSync({ cwd: ROOT }),
    ].filter(
      (file) =>
        file !== OWNER &&
        !file.endsWith(".test.tsx") &&
        HAND_WRITTEN.test(readFileSync(path.join(ROOT, file), "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("recognises the pattern", () => {
    expect(HAND_WRITTEN.test('className="hidden group-focus-within:flex group-hover:flex"')).toBe(true);
    expect(HAND_WRITTEN.test('className="hidden group-hover:block"')).toBe(false);
  });
});
