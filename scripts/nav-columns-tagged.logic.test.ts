import { describe, expect, it } from "bun:test";
import { findUntaggedNavElements } from "./nav-columns-tagged.logic";

describe("findUntaggedNavElements", () => {
  it("flags an untagged aside and nav with their line", () => {
    const source = `const a = (\n  <aside className="w-56">x</aside>\n);\nconst b = <nav aria-label="x" />;`;
    expect(findUntaggedNavElements({ source })).toEqual([
      { tag: "aside", line: 2 },
      { tag: "nav", line: 4 },
    ]);
  });

  it("accepts data-nav-column and data-nav-ok, also on later lines of the tag", () => {
    const source = [
      '<aside data-nav-column="sidebar" className="a" />',
      "<nav",
      '  aria-label="Breadcrumb"',
      '  data-nav-ok="breadcrumb trail"',
      "  className={cn('a', b)}",
      ">",
    ].join("\n");
    expect(findUntaggedNavElements({ source })).toEqual([]);
  });

  it("is not fooled by a marker in the children, a `>` in a comment or an arrow function", () => {
    const source = [
      "<nav",
      "  // shell-sticky-ok: shown from 1440px (> md)",
      "  onClick={(event) => handle(event)}",
      '  className="a"',
      ">",
      '  <span data-nav-ok="child" />',
      "</nav>",
    ].join("\n");
    expect(findUntaggedNavElements({ source })).toEqual([
      { tag: "nav", line: 1 },
    ]);
  });

  it("ignores mentions in comments", () => {
    const source =
      "/**\n * Renders a labelled `<nav>` element.\n */\n// a <nav> here\n";
    expect(findUntaggedNavElements({ source })).toEqual([]);
  });

  it("ignores names that merely start with nav or aside", () => {
    expect(
      findUntaggedNavElements({
        source: "<navigation /><asideBar /><Nav />",
      }),
    ).toEqual([]);
  });
});
