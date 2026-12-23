import { describe, expect, it } from "bun:test";
import {
  findAnchorUses,
  findBrokenTargets,
  findRawDocsLinks,
  findStandaloneLinkTargets,
  headingAnchor,
  pageAnchors,
} from "./check-docs-links.logic.ts";

const raw = (source: string, file = "core/x/src/a.tsx") =>
  findRawDocsLinks({ file, source }).map((link) => link.line);

describe("findRawDocsLinks: the links the app wrote by hand before the helper", () => {
  it("flags the satellite dialog links", () => {
    expect(
      raw('<a href="/checkstack/user-guide/installation/images/">Which image do I need?</a>'),
    ).toEqual([1]);
    expect(raw('href="/checkstack/developer-guide/security/script-sandbox/"')).toEqual([1]);
  });
  it("flags a constant, a field-help path and the published site", () => {
    expect(raw('const DOCS = "/checkstack/user-guide/guides/run-browser-checks/";')).toEqual([1]);
    expect(raw('docsPath: "/user-guide/concepts/integrations/",')).toEqual([1]);
    expect(raw('const DOCS = "https://enyineer.github.io/checkstack/developer-guide";')).toEqual([1]);
    expect(raw('"/checkstack": backendUrl,')).toEqual([1]);
    expect(raw('app.get("/checkstack/*", handler);')).toEqual([1]);
  });
  it("leaves everything else with the word checkstack alone", () => {
    for (const line of [
      'const a = "/.checkstack/health";',
      'import x from "@checkstack/common";',
      'const p = "/api/checkstack/oauth/callback";',
      'const p = "/var/lib/checkstack/storage";',
      'const p = "/.well-known/checkstack/authorize-domain";',
      'const url = "postgres://checkstack:checkstack@localhost:5432/checkstack";',
      'const url = "https://checkstack";',
      "} else if (/checkstack/i.test(author)) {",
      'const repo = "https://github.com/enyineer/checkstack/releases";',
      'const slug = "user-guide/concepts/health-checks";',
    ]) {
      expect(raw(line)).toEqual([]);
    }
  });
  it("ignores comments and the helper itself", () => {
    expect(raw("// served at /checkstack/user-guide/")).toEqual([]);
    expect(raw(" * see /checkstack/user-guide/x/")).toEqual([]);
    expect(
      raw('export const DOCS_BASE_PATH = "/checkstack/user-guide/";', "core/common/src/docs-links.ts"),
    ).toEqual([]);
  });
});

describe("anchors", () => {
  it("slugs headings as the docs site does", () => {
    expect(headingAnchor({ heading: "Where to see the results" })).toBe("where-to-see-the-results");
    expect(headingAnchor({ heading: "`docsPath` and friends (v2)" })).toBe("docspath-and-friends-v2");
    expect(headingAnchor({ heading: "CSP101" })).toBe("csp101");
  });
  it("reads the headings of a page, skips code fences, numbers duplicates", () => {
    const anchors = pageAnchors({
      markdown: "# Title\n## One\n```md\n## Not a heading\n```\n## One\n### Custom {#my-id}\n",
    });
    expect([...anchors]).toEqual(["title", "one", "one-1", "my-id"]);
  });
  it("finds anchors written at a call site", () => {
    const uses = findAnchorUses({
      file: "a.tsx",
      source: 'x\ndocsPath({ slug: APP_DOC_SLUGS.automations, anchor: "results" })',
    });
    expect(uses).toEqual([{ file: "a.tsx", line: 2, key: "automations", anchor: "results" }]);
  });
});

describe("findBrokenTargets", () => {
  const pages = new Map([
    ["user-guide/a", { slug: "user-guide/a", anchors: new Set(["real"]) }],
  ]);
  it("reports a slug without a page and an anchor without a heading", () => {
    const broken = findBrokenTargets({
      slugs: { a: "user-guide/a", gone: "user-guide/gone" },
      anchorUses: [
        { file: "x.tsx", line: 3, key: "a", anchor: "real" },
        { file: "x.tsx", line: 4, key: "a", anchor: "missing" },
        { file: "x.tsx", line: 5, key: "nope", anchor: "real" },
      ],
      pages,
    });
    expect(broken.map((item) => item.where)).toEqual(["APP_DOC_SLUGS.gone", "x.tsx:4", "x.tsx:5"]);
  });
});

describe("findStandaloneLinkTargets", () => {
  it("reads the page and anchor of a published-site address", () => {
    const [target] = findStandaloneLinkTargets({
      file: "p.mjs",
      source: 'url: "https://enyineer.github.io/checkstack/developer-guide/frontend/ui-guards/#rules",',
    });
    expect(target).toEqual({
      file: "p.mjs",
      line: 1,
      slug: "developer-guide/frontend/ui-guards",
      anchor: "rules",
    });
  });
});
