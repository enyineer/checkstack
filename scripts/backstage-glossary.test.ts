/**
 * Guard (Backstage plan v2, decision 15): the review's claim action has ONE
 * word. The plan calls it "reject"; the UI once said "Ignore" while the
 * procedures, the AI tools and the docs said "reject". One concept, one word.
 *
 * The pinned label is "Reject link". Nothing a person reads (the review UI, the
 * procedure summaries and AI descriptions, the settings page, the interface
 * docs) may call this action "ignore". Internal identifiers (`ignoredAt`,
 * `backstageLinkIgnoreEntrySchema`, the tab's `"ignored"` value) are not
 * user-facing text and are left alone.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { BACKSTAGE_REJECT_LINK_LABEL } from "../plugins/backstage-common/src/glossary";

const ROOT = path.resolve(import.meta.dir, "..");

function listSources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".tsbuild") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) listSources(full, out);
    else if (/\.tsx?$/.test(entry) && !/\.(test|stories)\./.test(entry)) out.push(full);
  }
  return out;
}

/** Every file whose text a person reads for the Backstage link review. */
const SCANNED_FILES = [
  ...listSources(path.join(ROOT, "plugins/backstage-frontend/src")),
  path.join(ROOT, "plugins/backstage-common/src/rpc-contract.ts"),
  path.join(ROOT, "plugins/backstage-common/src/settings.ts"),
  path.join(ROOT, "plugins/backstage-common/src/review.ts"),
  path.join(
    ROOT,
    "docs/src/content/docs/developer-guide/integrations/backstage-interface.md",
  ),
];

/** The source without comments: a comment may name the old word. */
function withoutComments(source: string): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .replaceAll(/(^|[^:])\/\/.*$/gm, "$1");
}

const FORBIDDEN: ReadonlyArray<{ pattern: RegExp; use: string }> = [
  { pattern: /\bIgnore\b/, use: "the pinned label (Reject link)" },
  { pattern: /\bIgnored\b/, use: "the pinned label (Rejected)" },
  { pattern: /ignored list/i, use: "the rejected list" },
  { pattern: /Ignore the link/, use: "Reject the link" },
  { pattern: /linked by annotation in url:/, use: "a readable source (describeLinkSource)" },
];

describe("Backstage link review glossary", () => {
  it("pins the reject action label", () => {
    expect(BACKSTAGE_REJECT_LINK_LABEL).toBe("Reject link");
  });

  it("renders the review action with the pinned label", () => {
    const page = readFileSync(
      path.join(
        ROOT,
        "plugins/backstage-frontend/src/pages/BackstageLinksSection.tsx",
      ),
      "utf8",
    );
    expect(page).toContain("BACKSTAGE_REJECT_LINK_LABEL");
  });

  it("says reject, never ignore, in everything a person reads", () => {
    const offenders = SCANNED_FILES.flatMap((file) => {
      const source = file.endsWith(".md")
        ? readFileSync(file, "utf8")
        : withoutComments(readFileSync(file, "utf8"));
      return FORBIDDEN.filter(({ pattern }) => pattern.test(source)).map(
        ({ use }) => `${path.relative(ROOT, file)}: use ${use}`,
      );
    });
    expect(offenders).toEqual([]);
  });
});
