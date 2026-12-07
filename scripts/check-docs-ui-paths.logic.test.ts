import { describe, expect, it } from "bun:test";

import {
  appMounts,
  extractMentions,
  formatReport,
  normalizePath,
  parseCreateRoutes,
  pathMatchesPattern,
  validatePaths,
  validatePhrases,
} from "./check-docs-ui-paths.logic.ts";

const PATTERNS = [
  { path: "/healthcheck/config", source: "hc" },
  { path: "/healthcheck/config/:configId/edit", source: "hc" },
  { path: "/catalog", source: "catalog" },
  { path: "/catalog/system/:systemId", source: "catalog" },
  { path: "/status/:slug", source: "extra" },
];

describe("normalizePath", () => {
  it("drops query, hash and trailing slash", () => {
    expect(normalizePath("/a/b/?x=1")).toBe("/a/b");
    expect(normalizePath("/a#frag")).toBe("/a");
    expect(normalizePath("/")).toBe("/");
  });
});

describe("parseCreateRoutes", () => {
  it("prefixes every literal route with the plugin id", () => {
    const patterns = parseCreateRoutes({
      file: "core/x-common/src/routes.ts",
      text: `
        import { createRoutes } from "@checkstack/common";
        export const xRoutes = createRoutes("healthcheck", {
          config: "/config",
          edit: "/config/:configId/edit",
          home: "/",
          bare: "",
        });
      `,
    });
    expect(patterns.map((pattern) => pattern.path)).toEqual([
      "/healthcheck/config",
      "/healthcheck/config/:configId/edit",
      "/healthcheck",
      "/healthcheck",
    ]);
    expect(patterns[0]?.source).toBe("core/x-common/src/routes.ts");
  });

  it("uses an IA mount from the third argument when present", () => {
    const patterns = parseCreateRoutes({
      file: "routes.ts",
      text: `export const r = createRoutes("catalog", { home: "/", detail: "/:systemId" }, { mount: "systems" });`,
    });
    expect(patterns.map((pattern) => pattern.path)).toEqual([
      "/systems",
      "/systems/:systemId",
    ]);
  });
});

describe("extractMentions", () => {
  it("finds inline-code paths, app URLs and bold breadcrumbs with line numbers", () => {
    const text = [
      "Open `/healthcheck/config` to start.",
      "Visit http://localhost:3000/catalog/system/abc?tab=x for details.",
      "Then open **Settings > Integrations** or **Settings -> Authentication -> Users**.",
      "Not a phrase: **Bold** and `npm run build`.",
      "```bash",
      "curl http://localhost:3000/healthcheck/nope `/inside/fence`",
      "```",
    ].join("\n");
    const { paths, phrases } = extractMentions({ file: "a.md", text });
    expect(paths.map((mention) => [mention.path, mention.line])).toEqual([
      ["/healthcheck/config", 1],
      ["/catalog/system/abc", 2],
    ]);
    expect(phrases.map((mention) => [mention.segments, mention.line])).toEqual([
      [["Settings", "Integrations"], 3],
      [["Settings", "Authentication", "Users"], 3],
    ]);
  });
});

describe("extractMentions (URLs)", () => {
  it("keeps <placeholder> segments and drops trailing punctuation", () => {
    const { paths } = extractMentions({
      file: "a.md",
      text: "See http://localhost:3000/catalog/system/<id>. Or http://localhost:3000/incident/config, then stop.",
    });
    expect(paths.map((mention) => mention.path)).toEqual([
      "/catalog/system/<id>",
      "/incident/config",
    ]);
  });
});

describe("pathMatchesPattern", () => {
  it("matches literal and param segments", () => {
    expect(
      pathMatchesPattern({ path: "/healthcheck/config", pattern: "/healthcheck/config" }),
    ).toBe(true);
    expect(
      pathMatchesPattern({
        path: "/healthcheck/config/123/edit",
        pattern: "/healthcheck/config/:configId/edit",
      }),
    ).toBe(true);
    expect(
      pathMatchesPattern({
        path: "/healthcheck/config/:configId/edit",
        pattern: "/healthcheck/config/:configId/edit",
      }),
    ).toBe(true);
    expect(
      pathMatchesPattern({ path: "/status/<slug>", pattern: "/status/:slug" }),
    ).toBe(true);
  });

  it("rejects wrong segments, lengths and placeholders on literal segments", () => {
    expect(
      pathMatchesPattern({ path: "/healthcheck/configs", pattern: "/healthcheck/config" }),
    ).toBe(false);
    expect(
      pathMatchesPattern({ path: "/healthcheck", pattern: "/healthcheck/config" }),
    ).toBe(false);
    expect(
      pathMatchesPattern({ path: "/catalog/<x>", pattern: "/catalog/system" }),
    ).toBe(false);
  });

  it("treats a trailing ... or * as 'any deeper route'", () => {
    expect(
      pathMatchesPattern({
        path: "/catalog/system/...",
        pattern: "/catalog/system/:systemId",
      }),
    ).toBe(true);
    expect(
      pathMatchesPattern({
        path: "/catalog/systems/...",
        pattern: "/catalog/system/:systemId",
      }),
    ).toBe(false);
  });
});

describe("validatePaths", () => {
  const mention = (path: string) => ({ file: "a.md", line: 1, path, raw: path });

  it("checks only app mounts and suggests routes under the same mount", () => {
    expect([...appMounts({ patterns: PATTERNS })].toSorted()).toEqual([
      "catalog",
      "healthcheck",
      "status",
    ]);
    const result = validatePaths({
      patterns: PATTERNS,
      mentions: [
        mention("/healthcheck/config"),
        mention("/catalog/systems/abc"),
        mention("/api/config"),
        mention("/proc/1/environ"),
        mention("/healthcheck"),
      ],
    });
    expect(result.checked).toBe(3);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]?.mention.path).toBe("/catalog/systems/abc");
    expect(result.problems[0]?.suggestions).toEqual([
      "/catalog",
      "/catalog/system/:systemId",
    ]);
  });
});

describe("validatePhrases", () => {
  it("validates breadcrumbs whose root is a known label", () => {
    const phrase = (segments: string[]) => ({
      file: "a.md",
      line: 1,
      segments,
      raw: segments.join(" > "),
    });
    const problems = validatePhrases({
      labels: [["Settings", "Integrations"], ["Settings", "Secrets"]],
      mentions: [
        phrase(["Settings", "Integrations"]),
        phrase(["settings"]),
        phrase(["Settings", "Infrastructure"]),
        phrase(["Applications", "Create App Integration"]),
      ],
    });
    expect(problems.map((problem) => problem.mention.segments)).toEqual([
      ["Settings", "Infrastructure"],
    ]);
  });
});

describe("formatReport", () => {
  it("prints findings and a report-only note", () => {
    const lines = formatReport({
      pathResult: {
        checked: 2,
        problems: [
          {
            mention: { file: "a.md", line: 4, path: "/catalog/x/y", raw: "/catalog/x/y" },
            suggestions: ["/catalog"],
          },
        ],
      },
      phrases: [],
      phraseProblems: undefined,
      labelSourceName: undefined,
      routeSourceName: "createRoutes definitions",
      strict: false,
    }).join("\n");
    expect(lines).toContain("! 1 app path(s) in the docs match no route");
    expect(lines).toContain("a.md:4  /catalog/x/y");
    expect(lines).toContain("not validated");
    expect(lines).toContain("--strict");
  });
});
