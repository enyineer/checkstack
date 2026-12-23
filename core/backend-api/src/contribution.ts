import { assertQualifiedBy, pluginError, type PluginMetadata } from "@checkstack/common";
import { z } from "zod";
import { auditConfigBounds } from "./config-audit";
import type { ExtensionPoint } from "./extension-point";

/**
 * How the id of a contributed definition is written.
 *
 * - `"local"`: without the plugin id (`"ping"`); the registry stores
 *   `<pluginId>.ping`.
 * - `"qualified"`: with it (`"acme.ping"`, build it with `qualifyId`).
 * - `"either"`: a local id, or one that is already qualified.
 * - `"legacy"`: `"qualified"`, except that built-in plugins keep the ids they
 *   stored before the rule existed.
 * - `"given"`: not the name of something a plugin owns (a Kubernetes-style
 *   kind, a word of the platform's vocabulary), so any id is accepted.
 */
export type ContributionIdMode =
  | "local"
  | "qualified"
  | "either"
  | "legacy"
  | "given";

/** What one method of an extension point's handle takes. */
export type ContributionRule =
  /** Not a definition: a notification, a query, a definition without an id. */
  | "call"
  | {
      ids: ContributionIdMode;
      /**
       * Where the id is in the first argument, as a dotted path. Several paths
       * for a union of definitions: the first one present counts. Default `id`.
       */
      idAt?: string | readonly string[];
      /** Where a definition names further namespaces its id may be in. */
      namespacesAt?: string;
      /**
       * Paths of `Versioned` configs the registry holds to the bounds contract
       * (every field described, every string, number and array bounded).
       */
      boundedConfigs?: readonly string[];
      /**
       * Paths of `Versioned` configs the host reads before anybody saved one, so
       * every field must be optional or have a default.
       */
      startsEmptyConfigs?: readonly string[];
    };

/** One rule per handle method, so a misspelled method is known as well. */
export type ContributionRules<T> = {
  readonly [K in keyof T]: ContributionRule;
};

function at({ value, path }: { value: unknown; path: string }): unknown {
  let current = value;
  for (const key of path.split(".")) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/**
 * Check one call on an extension point handle against what the point declares
 * (`createExtensionPoint({ contributions })`): the method exists, the id is
 * there and in the contributing plugin's namespace, no id is used twice, and
 * its config is described and bounded. Throws the first problem.
 *
 * The registries behind the points enforce the same rules on a running
 * instance. They live in the platform's runtime packages, which a plugin does
 * not import, so `createTestPlugin` and `checkstack-scripts doctor` use this.
 */
export function checkContribution({
  point,
  method,
  definition,
  plugin,
  firstParty,
  seen,
}: {
  point: Pick<ExtensionPoint<unknown>, "id" | "contributions">;
  method: string;
  /** The first argument of the call. */
  definition: unknown;
  plugin: Pick<PluginMetadata, "pluginId">;
  /** Whether the plugin ships with the platform. */
  firstParty: boolean;
  /** The ids this plugin already contributed; the caller keeps one per plugin. */
  seen: Set<string>;
}): void {
  const rules = point.contributions;
  // A point that declares nothing can only be checked by its owner.
  if (!rules) return;
  const { pluginId } = plugin;
  const rule = Object.hasOwn(rules, method) ? rules[method] : undefined;
  if (rule === undefined) {
    throw pluginError({
      code: "CSP206",
      message: `Plugin '${pluginId}' called '${method}' on the extension point '${point.id}', which has no such method. Available: ${Object.keys(rules).join(", ")}.`,
    });
  }
  if (rule === "call") return;

  const idPaths = rule.idAt === undefined ? ["id"] : [rule.idAt].flat();

  const id = idPaths
    .map((path) => at({ value: definition, path }))
    .find((value) => value !== undefined);
  if (typeof id !== "string" || id.length === 0) {
    throw pluginError({
      code: "CSP304",
      message: `Plugin '${pluginId}' registered a definition without an id on '${point.id}' (\`${idPaths.join("` or `")}\` is ${id === "" ? "empty" : "missing"}).`,
    });
  }
  const qualified =
    rule.ids === "qualified" ||
    (rule.ids === "legacy" && !firstParty) ||
    (rule.ids === "either" && id.includes("."));
  if (qualified) {
    const namespaces =
      rule.namespacesAt && at({ value: definition, path: rule.namespacesAt });
    assertQualifiedBy({
      id,
      pluginId,
      kind: point.id,
      ...(Array.isArray(namespaces) ? { allowedNamespaces: namespaces } : {}),
    });
  }

  const key = `${point.id}:${method}:${id}`;
  if (seen.has(key)) {
    throw pluginError({
      code: "CSP303",
      message: `Duplicate ${point.id} "${id}": plugin '${pluginId}' registered it twice.`,
    });
  }
  seen.add(key);

  for (const path of rule.boundedConfigs ?? []) {
    const schema = at({ value: definition, path: `${path}.schema` });
    if (!(schema instanceof z.ZodType)) continue;
    const issues = auditConfigBounds({ schema });
    if (issues.length > 0) {
      throw pluginError({
        code: "CSP307",
        message: `The ${path} schema of ${point.id} "${id}" (plugin '${pluginId}') breaks the bounds contract:\n${issues.map((issue) => `  - ${issue}`).join("\n")}`,
      });
    }
  }
  for (const path of rule.startsEmptyConfigs ?? []) {
    const schema = at({ value: definition, path: `${path}.schema` });
    if (!(schema instanceof z.ZodType)) continue;
    const required = (schema.safeParse({}).error?.issues ?? [])
      .filter((issue) => issue.code === "invalid_type")
      .map((issue) => issue.path.join("."));
    if (required.length > 0) {
      throw pluginError({
        code: "CSP207",
        message: `The ${path} schema of ${point.id} "${id}" (plugin '${pluginId}') has required fields without a default: ${required.join(", ")}. The host reads it before anybody configured it: make every field optional or give it a default.`,
      });
    }
  }
}
