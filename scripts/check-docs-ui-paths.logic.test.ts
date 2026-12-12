import { describe, expect, it } from "bun:test";

import {
  appMounts,
  extractMentions,
  extractSourcePhrases,
  formatReport,
  normalizePath,
  collectRouteModel,
  pathMatchesPattern,
  validatePaths,
  validatePhrases,
  validateSourcePhrases,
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

describe("collectRouteModel", () => {
  const route = ({
    id,
    fullPath,
    ia,
    legacy,
  }: {
    id: string;
    fullPath: string;
    ia?: unknown;
    legacy?: string[];
  }) => ({ id, pluginId: id.split(".")[0], fullPath, path: fullPath, ia, legacy });

  const modules = [
    {
      file: "core/auth-common/src/routes.ts",
      exports: {
        // The plugin mount is already applied in `fullPath` (the old regex
        // parser listed these as /auth/access and ignored the /settings mount).
        authRoutes: {
          pluginId: "auth",
          routes: {
            login: route({
              id: "auth.login",
              fullPath: "/auth/login",
              ia: { exempt: "auth-flow", reason: "sign-in" },
            }),
            settings: route({
              id: "auth.settings",
              fullPath: "/settings/access",
              ia: {
                parent: "settings.organization",
                label: "Teams and access",
                sections: [{ id: "users", label: "Users" }],
              },
              legacy: ["/auth/teams"],
            }),
          },
        },
        authLegacyRedirects: [
          { from: "/auth/settings", to: () => "/settings/access?tab=x" },
          { from: "/old/:id", to: ({ params }: { params: Record<string, string> }) => `/new/${params.id}` },
        ],
        AUTH_RETURN_TO_PARAM: "returnTo",
      },
    },
  ];

  it("uses the mounted full paths, legacy entries and function redirects", () => {
    const model = collectRouteModel({ modules });
    expect(model.patterns.map((pattern) => pattern.path)).toEqual([
      "/auth/login",
      "/settings/access",
    ]);
    expect(model.legacy.map((entry) => [entry.path, entry.target])).toEqual([
      ["/auth/teams", "/settings/access"],
      ["/auth/settings", "/settings/access"],
      ["/old/:id", "/new/:id"],
    ]);
  });

  it("derives breadcrumbs from the IA tree, skipping exempt routes", () => {
    const { breadcrumbs } = collectRouteModel({ modules });
    expect(breadcrumbs).toContainEqual(["Settings"]);
    expect(breadcrumbs).toContainEqual(["Settings", "Organization"]);
    expect(breadcrumbs).toContainEqual([
      "Settings",
      "Organization",
      "Teams and access",
    ]);
    expect(breadcrumbs).toContainEqual([
      "Settings",
      "Organization",
      "Teams and access",
      "Users",
    ]);
    expect(JSON.stringify(breadcrumbs)).not.toContain("auth.login");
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

describe("validatePaths (legacy)", () => {
  const mention = (path: string) => ({ file: "a.md", line: 1, path, raw: path });
  const legacy = [
    { path: "/incident/config", target: "/incidents", source: "x" },
    { path: "/incident/system/:systemId/incidents", target: "/systems/:systemId/incidents", source: "x" },
  ];

  it("reports a legacy path as legacy, not unknown, and counts its mount", () => {
    expect([...appMounts({ patterns: PATTERNS, legacy })]).toContain("incident");
    const result = validatePaths({
      patterns: PATTERNS,
      legacy,
      mentions: [
        mention("/incident/config"),
        mention("/incident/system/<id>/incidents"),
        mention("/incident/nope"),
      ],
    });
    expect(result.problems.map((problem) => problem.mention.path)).toEqual([
      "/incident/nope",
    ]);
    expect(result.legacyHits.map((hit) => hit.entry.target)).toEqual([
      "/incidents",
      "/systems/:systemId/incidents",
    ]);
  });

  it("accepts a legacy path only in a sentence that documents the redirect", () => {
    const result = validatePaths({
      patterns: PATTERNS,
      legacy,
      mentions: [
        { ...mention("/incident/config"), documentsRedirect: true },
        mention("/incident/config"),
      ],
    });
    expect(result.documentedRedirects).toBe(1);
    expect(result.legacyHits).toHaveLength(1);
    const extracted = extractMentions({
      file: "a.md",
      text: "Old `/incident/config` links redirect.\n\nOpen `/incident/config`.",
    }).paths.map((found) => found.documentsRedirect);
    expect(extracted).toEqual([true, false]);
  });

  it("prefers a canonical route over a legacy entry", () => {
    const result = validatePaths({
      patterns: [{ path: "/incident/config", source: "x" }],
      legacy,
      mentions: [mention("/incident/config")],
    });
    expect(result.legacyHits).toHaveLength(0);
    expect(result.problems).toHaveLength(0);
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

describe("validatePhrases (IA trails)", () => {
  const phrase = (segments: string[]) => ({
    file: "a.md",
    line: 1,
    segments,
    raw: segments.join(" > "),
  });
  const labels = [
    ["Settings"],
    ["Settings", "Organization"],
    ["Settings", "Organization", "Integrations"],
    ["Systems"],
  ];

  it("accepts a trail with the section skipped (in-order subsequence)", () => {
    expect(
      validatePhrases({
        labels,
        mentions: [
          phrase(["Settings", "Integrations"]),
          phrase(["Settings", "Organization", "Integrations"]),
        ],
      }),
    ).toEqual([]);
  });

  it("rejects wrong order, unknown labels and a different root", () => {
    const problems = validatePhrases({
      labels,
      mentions: [
        phrase(["Settings", "Integrations", "Organization"]),
        phrase(["Settings", "Platform"]),
        phrase(["Systems", "Integrations"]),
      ],
    });
    expect(problems).toHaveLength(3);
  });
});

describe("formatReport", () => {
  it("prints findings, legacy hits and the summary", () => {
    const lines = formatReport({
      pathResult: {
        checked: 2,
        legacyHits: [
          {
            mention: { file: "a.md", line: 9, path: "/incident/config", raw: "/incident/config" },
            entry: { path: "/incident/config", target: "/incidents", source: "x" },
          },
        ],
        problems: [
          {
            mention: { file: "a.md", line: 4, path: "/catalog/x/y", raw: "/catalog/x/y" },
            suggestions: ["/catalog"],
          },
        ],
        documentedRedirects: 0,
      },
      phrases: [],
      phraseProblems: undefined,
      labelSourceName: undefined,
      routeSourceName: "createRoutes definitions",
    }).join("\n");
    expect(lines).toContain("✗ 1 app path(s) in the docs match no route");
    expect(lines).toContain("a.md:4  /catalog/x/y");
    expect(lines).toContain("not validated");
    expect(lines).toContain("legacy, redirects to /incidents");
  });
});

describe("source text locations", () => {
  const labels = [
    ["Settings", "Organization", "Teams and access", "Applications"],
    ["Settings", "Personal", "Profile", "Sign-in methods"],
  ];

  it("extracts locations from strings and skips comments", () => {
    const mentions = extractSourcePhrases({
      file: "a.ts",
      text: [
        '"Create one under Settings > Access > Applications."',
        "// Settings > Nowhere",
        " * Settings > Nowhere either",
        '"Connect it under **Settings > Profile > Sign-in methods**"',
      ].join("\n"),
    });
    expect(mentions.map((m) => m.segments)).toEqual([
      ["Settings", "Access", "Applications"],
      ["Settings", "Profile", "Sign-in methods"],
    ]);
  });

  it("flags a trail the app does not have (the stale API docs label)", () => {
    const mentions = extractSourcePhrases({
      file: "a.ts",
      text: '"Create a key under Settings > Access > Applications ({keyPage})."',
    });
    expect(validateSourcePhrases({ mentions, labels })).toHaveLength(1);
  });

  it("accepts a real trail whose last label runs on into the sentence", () => {
    const mentions = extractSourcePhrases({
      file: "a.ts",
      text: '"Under Settings > Teams and access > Applications to create a key"',
    });
    expect(validateSourcePhrases({ mentions, labels })).toEqual([]);
  });
});
