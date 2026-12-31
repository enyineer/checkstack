import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * A `DropdownMenuItem` is a `menuitem`, which only means something inside a
 * menu. A popover is a dialog, so its items need a `MenuList` around them:
 * it names the menu and brings the arrow keys.
 */
describe("menus in popovers", () => {
  it("every popover with menu items uses MenuList", () => {
    const root = path.resolve(import.meta.dirname, "..");
    const files = [...new Glob("{core,plugins}/*/src/**/*.tsx").scanSync({ cwd: root })].filter(
      (file) => !file.endsWith(".test.tsx"),
    );
    const menus = files.filter((file) => {
      const text = readFileSync(path.join(root, file), "utf8");
      return text.includes("<DropdownMenuItem") && text.includes("<PopoverContent");
    });
    expect(menus.length).toBeGreaterThan(5);
    expect(
      menus.filter((file) => !readFileSync(path.join(root, file), "utf8").includes("<MenuList")),
    ).toEqual([]);
  });
});
