import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Guard (UX re-check M5): the Systems page and its Configure mode showed two
 * different "No systems yet" empty states. Both render NoSystemsEmptyState;
 * no other catalog source spells the title itself.
 */
const SRC = path.resolve(import.meta.dir, "../..");

describe("one No systems yet empty state", () => {
  it("is defined once and used by both the page and Configure mode", () => {
    const definers: string[] = [];
    const users: string[] = [];
    for (const rel of new Glob("**/*.tsx").scanSync({ cwd: SRC })) {
      if (/\.(test|stories)\.tsx$/.test(rel)) continue;
      const source = readFileSync(path.join(SRC, rel), "utf8");
      if (source.includes('"No systems yet"')) definers.push(rel);
      if (/<NoSystemsEmptyState\b/.test(source)) users.push(rel);
    }
    expect(definers).toEqual(["components/systems/NoSystemsEmptyState.tsx"]);
    expect(users.toSorted()).toEqual([
      "components/manage/SystemsTab.tsx",
      "components/systems/SystemsPage.tsx",
    ]);
  });
});
