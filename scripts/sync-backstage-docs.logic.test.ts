import { describe, expect, it } from "bun:test";
import {
  DESTINATION_SLUG,
  archiveUrl,
  bareFenceLines,
  entryFileName,
  extractLinkTargets,
  linkProblem,
  pageSlugs,
  parseLock,
  selectDocsEntries,
  slugOfFile,
  validatePage,
  validatePages,
} from "./sync-backstage-docs.logic.ts";

const SHA = "a".repeat(40);
const lockJson = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    repository: "enyineer/checkstack-backstage",
    ref: SHA,
    release: "v0.2.0",
    ...overrides,
  });

const PREFIX = `/checkstack/${DESTINATION_SLUG}`;
const page = ({ body = "Text.\n", extra = "" }: { body?: string; extra?: string } = {}) =>
  `---\ntitle: "T"\ndescription: "A page."\nsidebar:\n  order: 1\n${extra}---\n\n${body}`;

const known = new Set(["user-guide/concepts/health-checks", DESTINATION_SLUG]);
const validate = (content: string, publicFiles: string[] = []) =>
  validatePage({
    file: "a.md",
    content,
    knownSlugs: known,
    publicFileExists: (relative) => publicFiles.includes(relative),
  });

describe("lock schema", () => {
  it("accepts a full sha with or without a release", () => {
    expect(parseLock({ raw: lockJson() }).ref).toBe(SHA);
    expect(parseLock({ raw: lockJson({ release: null }) }).release).toBeNull();
  });

  it.each([
    ["a branch", "main"],
    ["a tag", "v0.2.0"],
    ["a short sha", "abc1234"],
    ["an uppercase sha", "A".repeat(40)],
    ["a 41 char sha", "a".repeat(41)],
  ])("rejects %s as the ref", (_name, ref) => {
    expect(() => parseLock({ raw: lockJson({ ref }) })).toThrow(/ref/);
  });

  it("rejects unknown keys, bad repositories and invalid JSON", () => {
    expect(() => parseLock({ raw: lockJson({ extra: 1 }) })).toThrow();
    expect(() => parseLock({ raw: lockJson({ repository: "no-slash" }) })).toThrow(/repository/);
    expect(() => parseLock({ raw: "{" })).toThrow(/not valid JSON/);
  });

  it("builds the codeload url", () => {
    expect(archiveUrl({ lock: parseLock({ raw: lockJson() }) })).toBe(
      `https://codeload.github.com/enyineer/checkstack-backstage/tar.gz/${SHA}`,
    );
  });
});

describe("archive entry selection", () => {
  it("keeps only flat md/mdx files directly in <top>/docs/", () => {
    const entries = [
      "repo-abc/",
      "repo-abc/README.md",
      "repo-abc/docs/",
      "repo-abc/docs/index.md",
      "repo-abc/docs/entity-page.mdx",
      "repo-abc/docs/img/logo.png",
      "repo-abc/docs/nested/page.md",
      "repo-abc/docs/notes.txt",
      "repo-abc/src/docs/x.md",
      "repo-abc/docs/../evil.md",
      "repo-abc/docs/a b.md",
    ];
    expect(selectDocsEntries({ entries })).toEqual([
      "repo-abc/docs/index.md",
      "repo-abc/docs/entity-page.mdx",
    ]);
    expect(entryFileName({ entry: "repo-abc/docs/index.md" })).toBe("index.md");
  });
});

describe("slugs", () => {
  it("derives lowercase slugs and maps index to the folder", () => {
    expect(slugOfFile({ file: "a/Index.md".replace("Index", "index") })).toBe("a");
    expect(slugOfFile({ file: "a/Overview-Page.md" })).toBe("a/overview-page");
    expect(pageSlugs({ files: ["index.md", "entity-page.mdx"] })).toEqual([
      DESTINATION_SLUG,
      `${DESTINATION_SLUG}/entity-page`,
    ]);
  });
});

describe("page validation", () => {
  it("rejects frontmatter that is not valid YAML, as Astro would", () => {
    const problems = validate(
      "---\ntitle: T\ndescription: The tab: what is installed.\nsidebar:\n  order: 1\n---\nx\n",
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toStartWith("a.md: frontmatter is not valid YAML:");
  });

  it("accepts unquoted YAML scalars without a colon-space", () => {
    expect(
      validate("---\ntitle: T\ndescription: The checkstack:* actions.\nsidebar:\n  order: 1\n---\nx\n"),
    ).toEqual([]);
  });

  it("accepts a good page", () => {
    expect(validate(page())).toEqual([]);
  });

  it("requires frontmatter, title, description and sidebar.order", () => {
    expect(validate("# No frontmatter\n")).toEqual(["a.md: missing frontmatter block"]);
    expect(
      validate('---\ndescription: "d"\nsidebar:\n  order: 1\n---\nx\n'),
    ).toEqual(["a.md: frontmatter is missing `title`"]);
    expect(validate('---\ntitle: "t"\nsidebar:\n  order: 1\n---\nx\n')).toEqual([
      "a.md: frontmatter is missing `description`",
    ]);
    expect(validate('---\ntitle: "t"\ndescription: "d"\n---\nx\n')).toEqual([
      "a.md: frontmatter is missing `sidebar.order`",
    ]);
  });

  it("limits the description to under 160 characters", () => {
    const long = "x".repeat(160);
    const ok = "x".repeat(159);
    const make = (d: string) =>
      `---\ntitle: "t"\ndescription: "${d}"\nsidebar:\n  order: 1\n---\nx\n`;
    expect(validate(make(long)).join()).toContain("160 characters");
    expect(validate(make(ok))).toEqual([]);
  });

  it("rejects em and en dashes", () => {
    expect(validate(page({ body: `a ${String.fromCodePoint(0x2014)} b\n` })).join()).toContain("dash");
    expect(validate(page({ body: `a ${String.fromCodePoint(0x2013)} b\n` })).join()).toContain("dash");
    expect(validate(page({ body: "a - b\n" }))).toEqual([]);
  });

  it("rejects bare code fences but not language fences or closing fences", () => {
    expect(validate(page({ body: "```\ncode\n```\n" })).join()).toContain("bare");
    expect(validate(page({ body: "```ts\ncode\n```\n" }))).toEqual([]);
    expect(bareFenceLines({ body: "```bash\nx\n```\n\n```\ny\n```" })).toEqual([5]);
  });

  it("rejects relative links but not anchors, urls or code samples", () => {
    expect(validate(page({ body: "[a](./a.md)\n" })).join()).toContain("relative link");
    expect(validate(page({ body: "[a](../x/)\n" })).join()).toContain("relative link");
    expect(validate(page({ body: "[a](other.md)\n" })).join()).toContain("relative link");
    expect(validate(page({ body: "[a](#local) [b](https://example.com/x.md) [c](mailto:a@b.c)\n" }))).toEqual([]);
    expect(validate(page({ body: "`[a](./a.md)`\n```md\n[a](./a.md)\n```\n" }))).toEqual([]);
  });

  it("rejects root links outside the base", () => {
    expect(validate(page({ body: "[a](/plugins/x)\n" })).join()).toContain("outside the /checkstack/ base");
  });

  it("resolves /checkstack/ links against existing pages, ignoring anchor and query", () => {
    expect(
      validate(page({ body: "[a](/checkstack/user-guide/concepts/health-checks/#x) [b](/checkstack/user-guide/concepts/Health-Checks?y=1)\n" })),
    ).toEqual([]);
    expect(validate(page({ body: "[a](/checkstack/user-guide/missing/)\n" })).join()).toContain(
      'no docs page "user-guide/missing"',
    );
  });

  it("accepts public files and deployed subsites", () => {
    expect(validate(page({ body: "[a](/checkstack/examples/a.yml)\n" }), ["examples/a.yml"])).toEqual([]);
    expect(validate(page({ body: "[a](/checkstack/storybook/)\n" }))).toEqual([]);
  });

  it("extracts hero-free markdown and href targets", () => {
    expect(
      extractLinkTargets({ body: 'See [a](/checkstack/a/) <a href="/checkstack/b/">b</a> `[c](./c.md)`' }),
    ).toEqual(["/checkstack/a/", "/checkstack/b/"]);
    expect(
      linkProblem({ target: "/checkstack/", knownSlugs: new Set([""]), publicFileExists: () => false }),
    ).toBeUndefined();
  });
});

describe("pages validation", () => {
  const publicFileExists = () => false;

  it("requires index.md", () => {
    const problems = validatePages({
      pages: new Map([["a.md", page()]]),
      existingSlugs: new Set(),
      publicFileExists,
    });
    expect(problems.join()).toContain("index.md: the landing page is missing");
  });

  it("resolves links between synced pages", () => {
    const pages = new Map([
      ["index.md", page({ body: `[a](${PREFIX}/a/) [self](${PREFIX}/)\n` })],
      ["a.md", page({ body: `[b](${PREFIX}/b/)\n` })],
    ]);
    const problems = validatePages({ pages, existingSlugs: new Set(), publicFileExists });
    expect(problems).toEqual([`a.md: link "${PREFIX}/b/": no docs page "${DESTINATION_SLUG}/b"`]);
  });

  it("reports every problem across pages", () => {
    const pages = new Map([
      ["index.md", page({ body: "[x](./x.md)\n" })],
      ["a.md", "no frontmatter"],
    ]);
    expect(
      validatePages({ pages, existingSlugs: new Set(), publicFileExists }).length,
    ).toBeGreaterThanOrEqual(2);
  });
});
