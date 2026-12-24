import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { GIT_MANAGED_LABEL, GIT_MANAGED_REASON } from "../core/gitops-common/src/managed-text";

/**
 * Guard (BC-28): something a file in Git owns is locked with ONE wording,
 * `GIT_MANAGED_LABEL` and `GIT_MANAGED_REASON`. Before, the badge, the tooltip
 * and the banner of one page said it in three ways ("Managed by GitOps",
 * "Managed in Git", "change the fields in the source repository").
 */
const ROOT = path.resolve(import.meta.dir, "..");
const GLOBS = [
  "core/*-frontend/src/**/*.{ts,tsx}",
  "plugins/*-frontend/src/**/*.{ts,tsx}",
  "core/ui/src/**/*.{ts,tsx}",
  "core/backend-api/src/gitops-lock.ts",
];

/** The old names, and the shared sentence written out by hand. */
const FORBIDDEN = [
  /\bmanaged (?:by|from) gitops\b/i,
  /\bsource yaml\b/i,
  /["'`>]\s*Managed in Git\b/,
  /\bchange (?:it|the fields) in the (?:git|source) repository/i,
];

const withoutComments = (source: string) =>
  source.replaceAll(/\/\*[\s\S]*?\*\//g, "").replaceAll(/^\s*\/\/.*$/gm, "");

const hits = (source: string) =>
  FORBIDDEN.flatMap((pattern) => pattern.exec(withoutComments(source))?.[0].trim() ?? []);

describe("the lock of what Git owns has one name", () => {
  test("the shared texts", () => {
    expect(GIT_MANAGED_LABEL).toBe("Managed in Git");
    expect(GIT_MANAGED_REASON).toBe("Managed in Git. Change it in the repository.");
  });

  test("the guard sees the old wordings", () => {
    expect(hits('title="Managed by GitOps"')).toHaveLength(1);
    expect(hits("<p>\n  Managed in Git\n</p>")).toHaveLength(1);
    expect(hits("change the fields in the source repository")).toHaveLength(1);
    expect(hits("{GIT_MANAGED_LABEL}")).toEqual([]);
  });

  test("no page writes its own", () => {
    const offenders = GLOBS.flatMap((pattern) => [...new Glob(pattern).scanSync(ROOT)])
      .filter((file) => !/\.(?:test|stories)\.tsx?$|\/generated\//.test(file))
      .flatMap((file) =>
        hits(readFileSync(path.join(ROOT, file), "utf8")).map((text) => `${file}: "${text}"`),
      );
    expect(offenders).toEqual([]);
  });
});
