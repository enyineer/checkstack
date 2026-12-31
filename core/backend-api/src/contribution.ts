import { parseQualifiedId, qualifyId, type PluginMetadata } from "@checkstack/common";
import { pluginError } from "@checkstack/common/host";
import { z } from "zod";
import { auditConfigBounds } from "./config-audit";
import type { ExtensionPoint } from "./extension-point";

/**
 * How the id of a contributed definition reaches the owner of the point.
 *
 * A contributor passes a LOCAL id (`"ping"`). The id with its own plugin id in
 * front (`"acme.ping"`) means the same, so a constant built with `qualifyId`
 * works too; an id in another plugin's namespace is refused. The host then
 * hands the owner the form it stores:
 *
 * - `"local"`: without the plugin id; the owner's registry adds it.
 * - `"qualified"`: with it.
 * - `"legacy"`: `"qualified"`, except that built-in plugins keep the ids they
 *   stored before the rule existed, exactly as they pass them.
 * - `"given"`: not the name of something a plugin owns (a Kubernetes-style
 *   kind, a word of the platform's vocabulary), so any id is accepted as is.
 */
export type ContributionIdMode = "local" | "qualified" | "legacy" | "given";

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

/** `definition` with the id at `path` replaced; a changed copy, never a mutation. */
function withIdAt({
  definition,
  path,
  id,
}: {
  definition: object;
  path: readonly string[];
  id: string;
}): object {
  const [key, ...rest] = path;
  if (key === undefined) return definition;
  const child = (definition as Record<string, unknown>)[key];
  const value =
    rest.length === 0 ? id : withIdAt({ definition: child as object, path: rest, id });
  const prototype: unknown = Object.getPrototypeOf(definition);
  if (prototype === Object.prototype || prototype === null) {
    return { ...definition, [key]: value };
  }
  // A class instance: spreading it would lose its methods, and its private
  // fields only work on the instance itself.
  return new Proxy(definition, {
    get: (target, property) => {
      if (property === key) return value;
      const member: unknown = Reflect.get(target, property, target);
      return typeof member === "function" ? (member.bind(target) as unknown) : member;
    },
  });
}

/** The id of `definition` under `rule`, and the path it was found at. */
function contributedIdAt({
  rule,
  definition,
}: {
  rule: Exclude<ContributionRule, "call">;
  definition: unknown;
}): { id: string; path: string } | undefined {
  for (const path of rule.idAt === undefined ? ["id"] : [rule.idAt].flat()) {
    const id = at({ value: definition, path });
    if (typeof id === "string" && id.length > 0) return { id, path };
  }
  return undefined;
}

/**
 * What the owner of a point receives for one call: the definition with its id
 * in the form the point declares (see {@link ContributionIdMode}). This is the
 * ONE place that decides whether an id is the contributor's, so no extension
 * point has its own rule for it. Throws for an id in a foreign namespace;
 * returns the definition itself when its id is already right.
 */
export function normalizeContribution<TDefinition>({
  point,
  method,
  definition,
  plugin,
  firstParty,
}: {
  point: Pick<ExtensionPoint<unknown>, "id" | "contributions">;
  method: string;
  definition: TDefinition;
  plugin: Pick<PluginMetadata, "pluginId">;
  /** Whether the plugin ships with the platform. */
  firstParty: boolean;
}): TDefinition {
  const rules = point.contributions;
  const rule = rules && Object.hasOwn(rules, method) ? rules[method] : undefined;
  if (rule === undefined || rule === "call" || rule.ids === "given") return definition;
  if (rule.ids === "legacy" && firstParty) return definition;
  const found = contributedIdAt({ rule, definition });
  // The owner reports a missing id, with its own name for the thing.
  if (!found || typeof definition !== "object" || definition === null) return definition;

  const { pluginId } = plugin;
  const parsed = parseQualifiedId({ id: found.id });
  if (parsed && parsed.pluginId !== pluginId) {
    const namespaces =
      rule.namespacesAt && at({ value: definition, path: rule.namespacesAt });
    if (Array.isArray(namespaces) && namespaces.includes(parsed.pluginId)) return definition;
    throw pluginError({
      code: "CSP302",
      message: `Plugin '${pluginId}': ${point.id} id "${found.id}" is in the namespace of '${parsed.pluginId}'. Pass a local id without a dot; an id with a dot must start with "${pluginId}.".`,
    });
  }
  const localId = parsed ? parsed.localId : found.id;
  const id = rule.ids === "local" ? localId : qualifyId({ pluginId, localId });
  if (id === found.id) return definition;
  return withIdAt({ definition, path: found.path.split("."), id }) as TDefinition;
}

/**
 * `handle` as a contributing plugin gets it from the host: every definition it
 * registers goes through {@link normalizeContribution} first. For a test or a
 * script that calls an extension point's factory without a running host.
 */
export function contributionHandle<T>({
  point,
  handle,
  plugin,
}: {
  point: Pick<ExtensionPoint<T>, "id" | "contributions">;
  /** What the point's factory returned for `plugin`. */
  handle: T;
  plugin: Pick<PluginMetadata, "pluginId" | "firstParty">;
}): T {
  return new Proxy(handle as object, {
    get: (target, method) => {
      const member: unknown = Reflect.get(target, method, target);
      if (typeof member !== "function" || typeof method === "symbol") return member;
      return (definition: unknown, ...rest: unknown[]) =>
        member.call(
          target,
          normalizeContribution({
            point,
            method,
            definition,
            plugin,
            firstParty: plugin.firstParty === true,
          }),
          ...rest,
        ) as unknown;
    },
  }) as T;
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

  const found = contributedIdAt({ rule, definition });
  if (!found) {
    const empty = idPaths.some((path) => at({ value: definition, path }) === "");
    throw pluginError({
      code: "CSP304",
      message: `Plugin '${pluginId}' registered a definition without an id on '${point.id}' (\`${idPaths.join("` or `")}\` is ${empty ? "empty" : "missing"}).`,
    });
  }
  const normalized = normalizeContribution({ point, method, definition, plugin, firstParty });
  const id = contributedIdAt({ rule, definition: normalized })?.id ?? found.id;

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
