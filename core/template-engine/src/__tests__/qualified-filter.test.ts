import { describe, expect, it } from "bun:test";
import { createDefaultFilterRegistry, parseTemplate, render } from "..";

describe("qualified filter names", () => {
  const filters = createDefaultFilterRegistry();
  filters.register("my-plugin.shout", (value) => String(value).toUpperCase());
  filters.register("plain.exclaim", (value) => `${String(value)}!`);

  it("parses and renders a dot-qualified filter", () => {
    expect(
      render(
        parseTemplate("{{ v | plain.exclaim }}"),
        { v: "hi" },
        { filters },
      ),
    ).toBe("hi!");
  });

  it("allows hyphens only inside a filter name", () => {
    expect(
      render(
        parseTemplate("{{ v | my-plugin.shout }}"),
        { v: "hi" },
        { filters },
      ),
    ).toBe("HI");
    expect(() => parseTemplate("{{ artifacts.my-plugin.issue }}")).toThrow();
  });

  it("chains a qualified filter after a built-in one", () => {
    expect(
      render(
        parseTemplate("{{ v | trim | my-plugin.shout }}"),
        { v: " hi " },
        { filters },
      ),
    ).toBe("HI");
  });
});
