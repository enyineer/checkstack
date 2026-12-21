import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { resolveText } from "../core/common/src/index.ts";
import {
  buildRealToolSet,
} from "./check-ai-surface";
import { checkToolTitles } from "./check-ai-surface.logic";
import type { SurfaceProblem } from "./check-ai-surface.logic";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";

/**
 * Guard (required display names): every plugin-defined id that a plugin
 * registers carries a human NAME, and that name is not just the id again. A
 * user never reads a raw id, so a definition without a real name is a bug in
 * the plugin, not something the UI should paper over.
 *
 * Two layers:
 * 1. every `plugin-metadata.ts` declares `title` (the plugin's own display
 *    name, used for owner badges and capability groups);
 * 2. every registration the recording harness captures (collectors,
 *    strategies, kinds, triggers, actions, notification strategies, widgets,
 *    data sources, gitops kinds, ...) that carries an id also carries a
 *    non-empty `label` / `title` / `displayName` / `noun` that differs from it.
 */

const ROOT = join(import.meta.dir, "..");

/** The property that carries a definition's id, in order of preference. */
const ID_KEYS = ["id", "kind", "sourceId", "dataSourceId", "widgetId", "qualifiedId"] as const;
const NAME_KEYS = ["label", "title", "displayName", "noun", "name"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** Resolve a `Text` (plain string or message ref) to a string; undefined when not text. */
function textOf(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (isRecord(value) && typeof value.defaultMessage === "string") return value.defaultMessage;
  try {
    const resolved = resolveText(value as never);
    return typeof resolved === "string" ? resolved : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Registration arguments that carry an id but are not DEFINITIONS of a
 * user-facing thing (a hook subscription, a service, an entity writer, a
 * fixture). Each entry says why; keep this list short.
 */
const NOT_A_DEFINITION = new Set<string>([
  // Method names whose argument is plumbing, not a definition.
  "registerInit",
  "registerService",
  "registerExtensionPoint",
  "registerAccessRules",
  "registerResource",
  "registerRouter",
  "registerCleanup",
  "registerEntityWriter",
  "registerHook",
  "registerListener",
  "registerWorker",
  "registerJob",
  "registerPermissions",
  // A kind extension adds a spec fragment to another plugin's kind: it has no name of its own.
  "registerKindExtension",
]);

describe("display names are required", () => {
  test("every plugin-metadata.ts declares a title", async () => {
    const missing: string[] = [];
    for (const pattern of ["core/*/src/plugin-metadata.ts", "plugins/*/src/plugin-metadata.ts"]) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        const source = readFileSync(join(ROOT, file), "utf8");
        if (!/\bpluginId:\s*"/.test(source)) continue;
        if (!/\btitle:\s*"/.test(source)) missing.push(file);
      }
    }
    expect(missing).toEqual([]);
  });

  test("every registered definition has a name that is not its id", async () => {
    const captured = await captureRegistrations({ root: ROOT, afterPluginsReady: true });
    const problems: string[] = [];
    for (const { pluginId, method, arg } of captured.calls) {
      if (NOT_A_DEFINITION.has(method) || !isRecord(arg)) continue;
      const idKey = ID_KEYS.find((key) => typeof arg[key] === "string");
      if (!idKey) continue;
      // Only things that are registered as a definition: they carry behaviour or a schema.
      const looksLikeDefinition =
        "config" in arg ||
        "schema" in arg ||
        "specSchema" in arg ||
        "execute" in arg ||
        "check" in arg ||
        "list" in arg ||
        "kinds" in arg ||
        "resolve" in arg ||
        "create" in arg ||
        "filter" in arg ||
        "sizeClass" in arg ||
        "accessRule" in arg ||
        "mutedFor" in arg ||
        "readTimelines" in arg ||
        "readForPrincipal" in arg;
      if (!looksLikeDefinition) continue;
      const id = arg[idKey] as string;
      const name = NAME_KEYS.map((key) => textOf(arg[key])).find(
        (value) => value !== undefined && value.trim() !== "",
      );
      if (name === undefined) problems.push(`${pluginId} ${method}: "${id}" has no label/title/displayName`);
      // A git-ops kind ("System", "Automation") IS the product noun; its label may equal it.
      else if (name.trim() === id && idKey !== "kind") problems.push(`${pluginId} ${method}: "${id}" is named by its own id`);
    }
    expect(problems.toSorted()).toEqual([]);
  }, 120_000);

  test("every AI tool (hand-authored and projected) has a plugin-supplied title that is not its id", async () => {
    const problems: SurfaceProblem[] = [];
    const { registry } = await buildRealToolSet({ problems });
    const tools = registry.getTools();
    // Not vacuous: the real tool set is large.
    expect(tools.length).toBeGreaterThan(100);
    const titleProblems = checkToolTitles({
      tools: tools.map((tool) => ({
        name: tool.name,
        title: textOf(tool.title) ?? "",
      })),
    });
    expect(titleProblems.map((p) => `${p.subject}: ${p.message}`)).toEqual([]);
    // Fails when a title is blanked.
    expect(
      checkToolTitles({ tools: [{ name: tools[0]!.name, title: "" }] }),
    ).toHaveLength(1);
  }, 120_000);
});
