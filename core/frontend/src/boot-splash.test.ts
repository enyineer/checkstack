import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { porcelainTokens } from "@checkstack/ui";

/**
 * The boot splash in index.html is inlined CSS (it paints before the app CSS
 * loads), so it cannot use the theme variables. This keeps its literal
 * colours in lock-step with the Porcelain token source.
 */
const html = fs.readFileSync(
  path.join(import.meta.dir, "..", "index.html"),
  "utf8",
);

function splashColour({ comment }: { comment: string }): string | undefined {
  const match = new RegExp(`(#[0-9A-Fa-f]{6}); /\\* ${comment} \\*/`).exec(
    html,
  );
  return match?.[1].toUpperCase();
}

describe("boot splash colours", () => {
  it("uses the porcelain ground for both themes", () => {
    expect(splashColour({ comment: "porcelain light ground" })).toBe(
      porcelainTokens.light.ground,
    );
    expect(splashColour({ comment: "porcelain dark ground" })).toBe(
      porcelainTokens.dark.ground,
    );
  });

  it("uses porcelain ink and border for the ring", () => {
    expect(splashColour({ comment: "porcelain light ink" })).toBe(
      porcelainTokens.light.ink,
    );
    expect(splashColour({ comment: "porcelain dark ink" })).toBe(
      porcelainTokens.dark.ink,
    );
    expect(splashColour({ comment: "porcelain light border" })).toBe(
      porcelainTokens.light.border,
    );
    expect(splashColour({ comment: "porcelain dark border" })).toBe(
      porcelainTokens.dark.border,
    );
  });

  it("carries no violet", () => {
    expect(html).not.toContain("262 83% 58%");
    expect(html).not.toContain("263 70% 65%");
  });
});
