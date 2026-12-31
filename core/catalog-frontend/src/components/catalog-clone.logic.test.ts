import { describe, expect, test } from "bun:test";
import { CLONE_SCOPE_NOTE } from "./catalog-clone.logic";

describe("CLONE_SCOPE_NOTE", () => {
  test("states what a clone does NOT carry over", () => {
    expect(CLONE_SCOPE_NOTE).toContain("health checks are not copied");
    expect(CLONE_SCOPE_NOTE).toContain("custom fields");
  });
});
