/**
 * Guards for the operations surfaces (automation, integrations, notifications,
 * AI assistant, on-call, voice). Each one pins a bug class QA found:
 *
 * 1. No storage jargon in user-facing text: "(stored in seconds)" in a
 *    description tells a person how the value is saved, not what it does.
 * 2. American English in user-facing strings (the docs style rule).
 * 3. Every page under an automation route names the automation in the
 *    breadcrumb instead of showing the generic "Automation".
 * 4. Every notification strategy reports a failed send through
 *    `describeDeliveryError`, so a DNS failure never reaches a person as
 *    `getaddrinfo ENOTFOUND host`.
 */
import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

const OWNED_PREFIXES = [
  "core/automation-",
  "core/integration-",
  "core/notification-",
  "core/ai-",
  "core/oncall-",
  "core/voice-",
  "plugins/integration-",
  "plugins/notification-",
  "plugins/oncall-",
  "plugins/paging-",
  "plugins/voice-",
];

function sourceFiles(): string[] {
  const found: string[] = [];
  for (const group of ["core", "plugins"]) {
    const base = path.join(ROOT, group);
    for (const name of fs.readdirSync(base)) {
      const rel = `${group}/${name}`;
      if (!OWNED_PREFIXES.some((prefix) => rel.startsWith(prefix))) continue;
      const src = path.join(base, name, "src");
      if (fs.existsSync(src)) walk({ dir: src, found });
    }
  }
  return found;
}

function walk({ dir, found }: { dir: string; found: string[] }): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "generated" || entry.name === "node_modules") continue;
      walk({ dir: full, found });
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.(test|spec|stories)\./.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      found.push(full);
    }
  }
}

/** The string literals of a source file (single, double and template quotes), comments excluded. */
function stringLiterals({ source }: { source: string }): string[] {
  const withoutComments = source
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .replaceAll(/(^|[^:])\/\/.*$/gm, "$1");
  return [...withoutComments.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)].map(
    (match) => match[1] ?? match[2] ?? match[3] ?? "",
  );
}

describe("operations UI copy", () => {
  const files = sourceFiles();

  it("never describes how a value is stored", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source = fs.readFileSync(file, "utf8");
      for (const literal of stringLiterals({ source })) {
        if (/\(stored (in|as) /i.test(literal)) {
          offenders.push(`${path.relative(ROOT, file)}: ${literal.slice(0, 80)}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("uses American English in user-facing strings", () => {
    const british = /\b(organis\w*|recognis\w*|dialled|summaris\w*|customis\w*|colour\w*|behaviour\w*|licence)\b/i;
    const offenders: string[] = [];
    for (const file of files) {
      const source = fs.readFileSync(file, "utf8");
      for (const literal of stringLiterals({ source })) {
        // Persisted status values and identifiers keep their spelling.
        if (/^[a-z_]+$/.test(literal)) continue;
        if (/\s/.test(literal) && british.test(literal)) {
          offenders.push(`${path.relative(ROOT, file)}: ${literal.slice(0, 80)}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("names the automation in the crumb of every automation page", () => {
    const pagesDir = path.join(ROOT, "core/automation-frontend/src/pages");
    const offenders: string[] = [];
    for (const name of fs.readdirSync(pagesDir)) {
      if (!name.endsWith("Page.tsx")) continue;
      const source = fs.readFileSync(path.join(pagesDir, name), "utf8");
      const readsAutomation = /useParams<\{[^}]*automationId/.test(source);
      if (readsAutomation && !source.includes("useAutomationCrumbLabel")) {
        offenders.push(name);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("reports notification send failures through describeDeliveryError", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const rel = path.relative(ROOT, file);
      if (!rel.startsWith("plugins/notification-") || !rel.includes("-backend/")) continue;
      const source = fs.readFileSync(file, "utf8");
      // A send failure message built from the raw error text.
      if (/error:\s*`[^`]*\$\{extractErrorMessage\(/.test(source) || /error:\s*extractErrorMessage\(/.test(source)) {
        offenders.push(rel);
      }
      if (/const message = extractErrorMessage\(error, "Unknown /.test(source)) {
        offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });
});
