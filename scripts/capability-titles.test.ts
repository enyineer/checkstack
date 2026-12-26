import { describe, expect, test } from "bun:test";
import path from "node:path";
import { Glob } from "bun";
import type { CapabilityDefinition } from "../core/common/src/index.ts";

/**
 * Guard: what a role can allow reads the same in every area. A title starts
 * with an agreed verb, and one that changes settings starts with "Manage":
 * "Build", "Edit" and "Configure" meant the same and made people look for a
 * difference.
 */
const ROOT = path.resolve(import.meta.dir, "..");

/** Seeing something. */
const SEE = ["View", "See"];
/** One narrow act each, on something that exists. */
const ACTS = [
  "Acknowledge", "Assign", "Create", "Ignore", "Install", "Pause", "Pin", "Place", "Publish",
  "Respond", "Replace", "Run", "Search", "Send", "Suppress", "Sync", "Test", "Use", "Mute", "Add",
];
const AGREED = new Set([...SEE, ...ACTS, "Manage"]);

function isCapability(value: unknown): value is CapabilityDefinition {
  return typeof value === "object" && value !== null && "ruleIds" in value && "level" in value;
}

async function allCapabilities(): Promise<CapabilityDefinition[]> {
  const found = new Map<string, CapabilityDefinition>();
  for await (const file of new Glob("{core,plugins}/*-common/src/capabilities.ts").scan({ cwd: ROOT })) {
    const module: Record<string, unknown> = await import(path.join(ROOT, file));
    for (const exported of Object.values(module)) {
      if (typeof exported !== "object" || exported === null) continue;
      for (const value of Object.values(exported)) {
        if (isCapability(value)) found.set(value.id, value);
      }
    }
  }
  return [...found.values()];
}

describe("titles of what a role can allow", async () => {
  const capabilities = await allCapabilities();

  test("start with an agreed verb", () => {
    expect(capabilities.length).toBeGreaterThan(80);
    const wrong = capabilities
      .filter(({ id, title }) => !AGREED.has(title.split(" ")[0] ?? ""))
      .map(({ id, title }) => `${id}: "${title}"`);
    expect(wrong).toEqual([]);
  });

  test("what nobody looks for by name is under Platform", () => {
    const groups = capabilities
      .filter(({ pluginId }) => ["cache", "queue", "navigation"].includes(pluginId))
      .map(({ group }) => group);
    expect(new Set(groups)).toEqual(new Set(["Platform"]));
  });

  test("everything about problems is in one group", () => {
    const groups = capabilities
      .filter(({ pluginId }) => ["triage", "problems"].includes(pluginId))
      .map(({ group, pluginTitle }) => group ?? pluginTitle);
    expect(new Set(groups)).toEqual(new Set(["Problems"]));
  });
});
