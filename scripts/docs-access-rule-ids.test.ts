import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import snapshot from "./access-registry.snapshot.json";

/**
 * A docs page that names an access rule names a real one. A reader types the id
 * into a role, a token or a contract, and an unknown id grants nothing.
 * `access-registry.test.ts` keeps the snapshot equal to the code.
 */
const DOCS = path.resolve(import.meta.dir, "../docs/src/content/docs");
const RULE_IDS = new Set(snapshot.ruleIds);
const PLUGIN_IDS = new Set(snapshot.ruleIds.map((id) => id.split(".")[0]!));

/** Dotted ids that end in a level and start with a plugin of the platform. */
export function unknownRuleIds({ text }: { text: string }): string[] {
  // A role draft lists capability ids, which look the same.
  const rules = text.replaceAll(/\b(?:added|removed): \[[^\]]*\]/g, "");
  return [...rules.matchAll(/[`"']([a-z][\w-]*(?:\.[\w-]+)+)[`"']/g)]
    .map((match) => match[1]!)
    .filter((id) => /\.(read|operate|manage)$/.test(id))
    .filter((id) => PLUGIN_IDS.has(id.split(".")[0]!.toLowerCase()) && !RULE_IDS.has(id));
}

describe("access rule ids in the docs", () => {
  it("finds an id without its resource, with a wrong case or with an extra part", () => {
    const text = "`satellite.manage` `statusPage.page.read` `healthcheck.healthcheck.configuration.read`";
    expect(unknownRuleIds({ text })).toHaveLength(3);
    expect(unknownRuleIds({ text: '`catalog.system.read` "acme.item.read" `itemAccess.read`' })).toEqual([]);
  });

  it("are all real", () => {
    // The list of permissions that changed names the old ids on purpose.
    const files = [...new Glob("**/*.{md,mdx}").scanSync(DOCS)]
      .filter((file) => file !== "developer-guide/reference/api-changes-1-0.md")
      .toSorted();
    const unknown = files.flatMap((file) =>
      unknownRuleIds({ text: readFileSync(path.join(DOCS, file), "utf8") }).map((id) => `${file}: ${id}`),
    );
    expect(unknown).toEqual([]);
  });
});
