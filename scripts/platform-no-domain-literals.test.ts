import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Guard (WP7 M16): the PLATFORM frontends carry no knowledge of a specific
 * contributor. A plugin author who installs a new cache backend, auth strategy,
 * speech provider or entity kind must get the same treatment as a first-party
 * one, so the platform reads declared metadata (capabilities, `noun`,
 * `advertises`, `RUN_SUBJECT_KINDS`, ...) instead of comparing against the
 * ids of today's contributors.
 *
 * Scans the non-test sources of the platform frontend packages (comments
 * stripped) for literals that name a contributor:
 *  - `"catalog.system" | "catalog.group" | "catalog.environment"` (domain entity kinds),
 *  - `"credential"` (the local sign-in strategy id), `"memory"` (the in-process
 *    queue/cache backend id), `"openai"` (a speech provider),
 *  - `.includes("incident")` style branching on a domain word,
 *  - the id of a DOMAIN status-page widget (`statuspage.incidents`, ...) or its
 *    DTO schema: those widgets are rendered by the plugin that owns them
 *    (WP8 A5), contributed from its lean public remote. status-page ships only
 *    the content widgets.
 */
const ROOT = path.join(import.meta.dir, "..");

const PLATFORM_FRONTENDS = [
  "frontend",
  "status-page-frontend",
  "automation-frontend",
  "cache-frontend",
  "queue-frontend",
  "auth-frontend",
  "pluginmanager-frontend",
  "voice-frontend",
  "satellite-frontend",
  "telemetry-frontend",
];

const FORBIDDEN: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  {
    name: "a catalog entity kind",
    pattern: /["'`]catalog\.(system|group|environment)["'`]/,
  },
  { name: 'the "credential" strategy id', pattern: /["'`]credential["'`]/ },
  { name: 'the "memory" backend id', pattern: /["'`]memory["'`]/ },
  { name: 'the "openai" provider', pattern: /["'`]openai["'`]/i },
  {
    name: "branching on a domain word",
    pattern: /\.includes\(\s*["'`](incident|maintenance|healthcheck)["'`]\s*\)/,
  },
  {
    name: "the id of a domain status-page widget",
    pattern:
      /(?:["'`]statuspage\.|BUILTIN_WIDGET_IDS\.)(banner|systemHealth|groupStatus|uptime|incidents|maintenance)\b/,
  },
  {
    name: "the DTO schema of a domain status-page widget",
    pattern:
      /\b(Banner|SystemHealth|GroupStatus|Uptime|Incidents|Maintenance)DtoSchema\b/,
  },
];

/** `<file>|<forbidden name>` -> why the literal is legitimate there. */
const ALLOWED: Record<string, string> = {
  "core/auth-frontend/src/components/access/user-access.logic.ts|a catalog entity kind":
    "display preference only: a team's grants list the catalog system group first; unknown types sort after it and nothing authorizes on the value",
};

function stripComments({ text }: { text: string }): string {
  return text
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .replaceAll(/^\s*\/\/.*$/gm, "");
}

function sources(): Array<{ file: string; code: string }> {
  const out: Array<{ file: string; code: string }> = [];
  for (const pkg of PLATFORM_FRONTENDS) {
    for (const file of new Glob(`core/${pkg}/src/**/*.{ts,tsx}`).scanSync({
      cwd: ROOT,
    })) {
      if (/\.(test|it\.test|stories)\.tsx?$/.test(file)) continue;
      if (/(fixture|test-support|test-utils)/.test(file)) continue;
      out.push({
        file,
        code: stripComments({ text: readFileSync(path.join(ROOT, file), "utf8") }),
      });
    }
  }
  return out;
}

describe("guard: platform frontends name no contributor", () => {
  const all = sources();

  it("scans the platform frontends", () => {
    expect(all.length).toBeGreaterThan(100);
  });

  for (const { name, pattern } of FORBIDDEN) {
    it(`never writes ${name}`, () => {
      const offenders = all
        .filter(({ file, code }) => pattern.test(code) && !ALLOWED[`${file}|${name}`])
        .map(({ file }) => file);
      expect(offenders).toEqual([]);
    });
  }

  it("keeps no stale allow-list entry", () => {
    const stale = Object.keys(ALLOWED).filter((key) => {
      const [file, name] = key.split("|");
      const source = all.find((candidate) => candidate.file === file);
      const rule = FORBIDDEN.find((candidate) => candidate.name === name);
      return !source || !rule || !rule.pattern.test(source.code);
    });
    expect(stale).toEqual([]);
  });
});
