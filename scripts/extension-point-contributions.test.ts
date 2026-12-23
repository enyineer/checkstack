import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import type { ContributionRules, ExtensionPoint } from "../core/backend-api/src/index.ts";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";

/**
 * Guard: what `createTestPlugin` and `doctor` reject is what the host rejects.
 *
 * The host's checks are in the registries behind the extension points; the ones
 * a plugin author can run are what each point declares in `contributions`.
 * Every point must declare them, the id rule must match the registry's, and
 * every contribution of this repository must pass.
 */
const ROOT = path.resolve(import.meta.dirname, "..");

function sources({ pattern }: { pattern: string }): Array<{ file: string; text: string }> {
  return [...new Bun.Glob(pattern).scanSync({ cwd: ROOT })]
    .filter((file) => !/\.test\.tsx?$|\/generated\/|node_modules/.test(file))
    .map((file) => ({ file, text: fs.readFileSync(path.join(ROOT, file), "utf8") }));
}

function isExtensionPoint(value: unknown): value is ExtensionPoint<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    "contributions" in value &&
    typeof (value as { id?: unknown }).id === "string"
  );
}

const declarations = sources({ pattern: "core/*/src/**/*.ts" }).filter(({ text }) =>
  /create(?:SingleOwner)?ExtensionPoint<[^(]*>\(/.test(text),
);

/** Registries whose name is not the id of their extension point. */
const REGISTRY_OF_POINT: Record<string, readonly string[]> = {
  "dashboards.block": ["dashboards.data-source", "dashboards.widget"],
  "telemetry.source": ["telemetry.sourceType"],
  "notification.acknowledgeAction": ["notification.acknowledge-action"],
  "notification.follow": ["notification.follow.target", "notification.follow.alertType"],
  "automation.entity": ["automation.entityKind"],
};

/** The registry stores an id it derived itself from what the plugin passed. */
const DERIVED: Record<string, string> = {
  "ai.tool": "the extension point qualifies a local name before the registry stores it",
  "gitops.providerType": "the registry qualifies the local id before it verifies it",
  "automation.template": "the registry qualifies the local id before it verifies it",
  "statuspage.widgetType": "the registry qualifies the local id before it verifies it",
  "embed.widget": "the registry qualifies a local id before it verifies it",
};

/** Id rules a registry's mode stands for. */
const RULES_OF_MODE: Record<string, readonly string[]> = {
  prefix: ["local"],
  verify: ["qualified"],
  legacy: ["legacy"],
  // A global registry also holds unqualified ids of the platform itself (`npm`);
  // what a plugin passes may still be qualified by the point.
  global: ["given", "legacy", "qualified"],
};

describe("extension point contribution rules", () => {
  it("are declared by every extension point", () => {
    const silent = declarations.flatMap(({ file, text }) =>
      [...text.matchAll(/create(?:SingleOwner)?ExtensionPoint<[^(]*>\(\{([\s\S]*?)\n\s*\}\)/g)]
        .filter((match) => !match[1]!.includes("contributions:"))
        .map(() => file),
    );
    expect(declarations.length).toBeGreaterThan(30);
    expect(silent).toEqual([]);
  });

  it("agree with the registry behind the point", async () => {
    const modes = new Map<string, string>();
    for (const { text } of sources({ pattern: "core/*/src/**/*.ts" })) {
      for (const match of text.matchAll(
        /createOwnedRegistry<[\s\S]*?name: "([^"]+)",[\s\S]*?idMode: "(\w+)"/g,
      )) {
        modes.set(match[1]!, match[2]!);
      }
    }
    const wrong: string[] = [];
    let compared = 0;
    for (const { file } of declarations) {
      const module = (await import(path.join(ROOT, file))) as Record<string, unknown>;
      for (const point of Object.values(module).filter(isExtensionPoint)) {
        if (DERIVED[point.id]) continue;
        const rules = Object.values(point.contributions as ContributionRules<object>);
        const ids = rules.flatMap((rule: ContributionRules<{ x: 1 }>["x"]) =>
          rule === "call" ? [] : [rule.ids],
        );
        for (const name of REGISTRY_OF_POINT[point.id] ?? [point.id]) {
          const mode = modes.get(name);
          if (mode === undefined || ids.length === 0) continue;
          compared += 1;
          if (!ids.every((id) => RULES_OF_MODE[mode]!.includes(id))) {
            wrong.push(`${point.id}: ids are "${ids.join('", "')}", registry ${name} is "${mode}"`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(compared).toBeGreaterThan(35);
  });

  it("accept every contribution of this repository", async () => {
    const captured = await captureRegistrations({ root: ROOT, afterPluginsReady: true });
    expect(captured.calls.length).toBeGreaterThan(300);
    expect(captured.contributionProblems).toEqual([]);
  }, 120_000);
});
