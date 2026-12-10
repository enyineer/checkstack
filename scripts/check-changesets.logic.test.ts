import { describe, expect, test } from "bun:test";
import { findChangesetIssues } from "./check-changesets.logic";

const workspacePackages = new Set(["@checkstack/a", "@checkstack/b"]);
const check = (content: string) =>
  findChangesetIssues({ file: "x.md", content, workspacePackages });

describe("findChangesetIssues", () => {
  test("accepts one package per line", () => {
    expect(
      check(
        "---\n\"@checkstack/a\": minor\n'@checkstack/b': patch\n---\n\nText\n",
      ),
    ).toEqual([]);
  });

  test("flags two packages on one line", () => {
    const issues = check('---\n"@checkstack/a @checkstack/b": minor\n---\n');
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain("one package per line");
  });

  test("flags an unknown package and a bad bump", () => {
    expect(check('---\n"@checkstack/zzz": minor\n---\n')[0]!.message).toContain(
      "unknown package",
    );
    expect(check('---\n"@checkstack/a": huge\n---\n')).toHaveLength(1);
  });

  test("flags a missing frontmatter", () => {
    expect(check("no frontmatter")).toHaveLength(1);
    expect(check('---\n"@checkstack/a": minor\n')).toHaveLength(1);
  });
});
