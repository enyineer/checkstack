import { describe, expect, test } from "bun:test";
import { findBuiltinIdBranches } from "./check-builtin-id-branches.logic.ts";

describe("findBuiltinIdBranches", () => {
  test("flags a switch case over a built-in id", () => {
    const source = [
      "switch (type) {",
      "  case BUILTIN_WIDGET_IDS.uptime:",
      "    return { days: 90 };",
      "}",
    ].join("\n");
    expect(findBuiltinIdBranches({ source })).toEqual([
      { line: 2, kind: "case", text: "case BUILTIN_WIDGET_IDS.uptime:" },
    ]);
  });

  test("flags comparisons on either side, strict or loose", () => {
    const source = [
      "const section = type === BUILTIN_VISUALIZATION_IDS.section;",
      "if (BUILTIN_WIDGET_IDS.links !== block.type) return;",
      'if (kind == BUILTIN_ACTION_IDS["notify"]) run();',
      "if (BUILTIN_WIDGET_IDS.text != t) skip();",
    ].join("\n");
    expect(findBuiltinIdBranches({ source }).map((f) => [f.line, f.kind])).toEqual([
      [1, "comparison"],
      [2, "comparison"],
      [3, "comparison"],
      [4, "comparison"],
    ]);
  });

  test("allows keying a renderer map or naming an id as a value", () => {
    const source = [
      "const renderers = {",
      "  [BUILTIN_WIDGET_IDS.banner]: BannerRenderer,",
      "};",
      "const type = suggested ?? BUILTIN_VISUALIZATION_IDS.text;",
      "const pick = () => BUILTIN_VISUALIZATION_IDS.table;",
      "onAdd={() => add(BUILTIN_VISUALIZATION_IDS.divider)}",
    ].join("\n");
    expect(findBuiltinIdBranches({ source })).toEqual([]);
  });

  test("ignores comments", () => {
    const source = [
      "// case BUILTIN_WIDGET_IDS.uptime:",
      "/* type === BUILTIN_WIDGET_IDS.text */",
    ].join("\n");
    expect(findBuiltinIdBranches({ source })).toEqual([]);
  });
});
