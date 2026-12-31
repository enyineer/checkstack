import { describe, expect, test } from "bun:test";
import {
  findChangesetIssues,
  findPackagesLeftBelowOne,
} from "./check-changesets.logic";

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

describe("breaking changes", () => {
  test("accepts a major bump with a BREAKING CHANGES list", () => {
    expect(
      check(
        '---\n"@checkstack/a": major\n"@checkstack/b": minor\n---\n\nText.\n\nBREAKING CHANGES:\n- `foo` is removed. Use `bar`.\n',
      ),
    ).toEqual([]);
  });

  test("flags a BREAKING CHANGES list without a major bump", () => {
    const issues = check(
      '---\n"@checkstack/a": minor\n---\n\nBREAKING CHANGES:\n- `foo` is removed.\n',
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain("bumps no package major");
  });

  test("flags a major bump without a BREAKING CHANGES heading", () => {
    const issues = check(
      '---\n"@checkstack/a": major\n---\n\nRemoved `foo`.\n',
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain("no BREAKING CHANGES: heading");
  });

  test("flags a major bump whose heading has no bullet", () => {
    const issues = check(
      '---\n"@checkstack/a": major\n---\n\nBREAKING CHANGES:\n\n`foo` is removed.\n',
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain("bullet list");
  });

  test("flags another spelling of the heading", () => {
    for (const heading of [
      "BREAKING CHANGES (type level only):",
      "## BREAKING CHANGES",
      "**BREAKING CHANGE:** foo",
    ]) {
      const issues = check(
        `---\n"@checkstack/a": major\n---\n\n${heading}\n- foo\n`,
      );
      expect(
        issues.some((issue) => issue.message.includes("spell the breaking")),
      ).toBe(true);
    }
  });

  test("does not treat prose about breaking changes as a heading", () => {
    expect(
      check(
        '---\n"@checkstack/a": minor\n---\n\nNot breaking: new in 1.0. No breaking changes for consumers.\n',
      ),
    ).toEqual([]);
  });
});

describe("@checkstack/sdk", () => {
  const withSdk = new Set([...workspacePackages, "@checkstack/sdk"]);

  test("flags the SDK in the frontmatter", () => {
    const issues = findChangesetIssues({
      file: "x.md",
      content: '---\n"@checkstack/sdk": minor\n---\n\nText\n',
      workspacePackages: withSdk,
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain("@checkstack/sdk");
  });

  test("flags the SDK named in the body", () => {
    expect(
      check(
        '---\n"@checkstack/a": minor\n---\n\nRegenerate `@checkstack/sdk`.\n',
      ),
    ).toHaveLength(1);
  });

  test("allows a longer package name", () => {
    expect(
      findChangesetIssues({
        file: "x.md",
        content: '---\n"@checkstack/sdk-extra": minor\n---\n\nText\n',
        workspacePackages: new Set(["@checkstack/sdk-extra"]),
      }),
    ).toEqual([]);
  });
});

describe("the 1.0 release takes every public package along", () => {
  const release = { name: "@checkstack/release", version: "0.149.0", private: true };
  const packages = [
    release,
    { name: "@checkstack/listed", version: "0.4.0", private: false },
    { name: "@checkstack/forgotten", version: "0.0.1", private: false },
    { name: "@checkstack/internal", version: "0.0.1", private: true },
    { name: "@checkstack/already-stable", version: "1.2.0", private: false },
    { name: "@checkstack/sdk", version: "0.149.0", private: false },
  ];
  const releaseChangeset =
    '---\n"@checkstack/release": major\n"@checkstack/listed": major\n---\n\nBREAKING CHANGES:\n- x\n';

  test("names the public packages that would stay on 0.x", () => {
    expect(
      findPackagesLeftBelowOne({
        packages,
        changesets: [
          releaseChangeset,
          '---\n"@checkstack/forgotten": minor\n---\n\nNew.\n',
        ],
      }),
    ).toEqual(["@checkstack/forgotten"]);
  });

  test("a major bump in any pending changeset counts", () => {
    expect(
      findPackagesLeftBelowOne({
        packages,
        changesets: [
          releaseChangeset,
          '---\n"@checkstack/forgotten": major\n---\n\nBREAKING CHANGES:\n- x\n',
        ],
      }),
    ).toEqual([]);
  });

  test("asks for nothing without a pending 1.0 release", () => {
    // Before anybody plans 1.0, and after `changeset version` consumed the list.
    expect(findPackagesLeftBelowOne({ packages, changesets: [] })).toEqual([]);
    // A later major release.
    expect(
      findPackagesLeftBelowOne({
        packages: packages.map((pkg) =>
          pkg.name === release.name ? { ...pkg, version: "1.4.0" } : pkg,
        ),
        changesets: [releaseChangeset],
      }),
    ).toEqual([]);
  });
});
