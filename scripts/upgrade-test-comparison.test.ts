import { describe, expect, test } from "bun:test";
import { lost } from "../core/e2e/upgrade/compare.ts";

/** core/e2e is not part of the unit run, so the logic of the upgrade test is tested here. */
describe("lost", () => {
  const before = {
    id: "a",
    title: "Board",
    tags: ["finance"],
    lastSeenAt: "2026-01-01",
    panels: [{ id: "p1", type: "text" }, { id: "p2", type: "stat" }],
  };

  test("additions, another order and moving clocks are no loss", () => {
    const after = {
      ...before,
      added: true,
      tags: ["new", "finance"],
      lastSeenAt: "2026-02-02",
      panels: [{ id: "p2", type: "stat", options: {} }, { id: "p1", type: "text" }, { id: "p3" }],
    };
    expect(lost({ before, after })).toEqual([]);
  });

  test("names every value that changed or is gone", () => {
    const after = { ...before, title: "Other", tags: [], panels: [{ id: "p1", type: "table" }] };
    expect(lost({ before, after })).toEqual([
      '.title: "Board" became "Other"',
      '.tags lost "finance"',
      '.panels[id=p1].type: "text" became "table"',
      ".panels[id=p2] is gone",
    ]);
  });

  test("a missing answer is a loss", () => {
    expect(lost({ before: [before], after: undefined })).toHaveLength(1);
    expect(lost({ before, after: null })).toHaveLength(1);
  });
});
