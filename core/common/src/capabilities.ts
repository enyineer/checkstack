import { declaringPluginId } from "./plugin-arguments";
import { pluginError } from "./plugin-errors";
import { type AccessRule } from "./access-utils";
import { resolveText, type Text } from "./text";
import type { PluginMetadata } from "./plugin-metadata";

// =============================================================================
// CAPABILITIES
//
// A capability is what an admin GRANTS: a titled, described bundle of access
// rules that says which other capabilities it needs (`requires`). Rules stay the
// enforcement detail (`proc({ access: [rule] })`); capabilities are the
// human-facing, cross-plugin layer on top. One definition serves the UI, the
// backend and AI agents (see `.claude/rules/ai-parity.md`).
// =============================================================================

/**
 * The shared level ladder: `view < operate < edit < admin`.
 *
 * - `view`: see things.
 * - `operate`: act on existing things without changing configuration
 *   (acknowledge, run now, pause, post an update, mute).
 * - `edit`: create and change configuration.
 * - `admin`: delete, publish, grant, change settings.
 */
export const CAPABILITY_LEVELS = ["view", "operate", "edit", "admin"] as const;
export type CapabilityLevel = (typeof CAPABILITY_LEVELS)[number];

const CAPABILITY_LEVEL_RANK: Record<CapabilityLevel, number> = {
  view: 0,
  operate: 1,
  edit: 2,
  admin: 3,
};

/** Rank of a capability level (higher = more powerful). */
export function capabilityLevelRank({
  level,
}: {
  level: CapabilityLevel;
}): number {
  return CAPABILITY_LEVEL_RANK[level];
}

/**
 * A fully-qualified capability id: `<pluginId>.<key>`, e.g. `incident.respond`.
 * The key never contains a dot, so the id splits unambiguously at the FIRST dot
 * boundary of the owning plugin id (plugin ids contain no dots either).
 * Capability ids live in their OWN namespace, separate from rule ids
 * (`<pluginId>.<resource>.<level>`); the two are never compared.
 */
export type CapabilityId = string;

/** A cross-plugin handle to a capability, usable in another plugin's `requires`. */
export interface CapabilityRef {
  readonly capabilityId: CapabilityId;
}

/** Declares that a capability's access can be inherited through a parent object. */
export interface CapabilityScope {
  /** Qualified parent resource type, e.g. `catalog.system`. */
  readonly type: string;
  /** Input/field path that names the parent ids, e.g. `systemIds`. */
  readonly via: string;
}

/** Author-facing definition of one capability (the value in `defineCapabilities`). */
export interface CapabilityInput<LocalKey extends string = string> {
  /** Short sentence-case name shown to admins, e.g. "Respond to incidents". */
  title: Text;
  /** One or two sentences: what holding this lets someone do. */
  description: Text;
  level: CapabilityLevel;
  /** The access rules this capability grants (every rule belongs to exactly one capability). */
  rules: readonly AccessRule[];
  /**
   * Capabilities that must be granted with this one: a local key of the same
   * `defineCapabilities` call, or a `ref` from another plugin's capabilities.
   * Granting includes everything required, transitively.
   */
  requires?: ReadonlyArray<CapabilityRef | NoInfer<LocalKey>>;
  /** Marks the only capabilities the Anonymous role may hold. Default false. */
  publicSafe?: boolean;
  /** Optional: access to this capability's objects can come from a parent object. */
  scopedBy?: CapabilityScope;
  /**
   * The heading it is shown under, when that is not the plugin's own title:
   * "Platform" for a plugin nobody looks for by name, or the title of the
   * feature it belongs to. Capabilities with the same heading share one group.
   */
  group?: Text;
}

/** A defined capability with qualified ids, as registered and served. */
export interface CapabilityDefinition {
  /** `<pluginId>.<key>` */
  readonly id: CapabilityId;
  readonly pluginId: string;
  /**
   * The owning plugin's display name (`pluginMetadata.title`), the heading its
   * capabilities are grouped under unless they name a `group`. Undefined only when the plugin forgot to
   * declare one (`validateCapabilityRegistry` reports it).
   */
  readonly pluginTitle?: string;
  /** The heading it is shown under instead of `pluginTitle`. */
  readonly group?: string;
  readonly key: string;
  readonly title: string;
  readonly description: string;
  readonly level: CapabilityLevel;
  /** The rules, as objects (for UI and docs). */
  readonly rules: readonly AccessRule[];
  /** The same rules as qualified ids (`<pluginId>.<resource>.<level>`). */
  readonly ruleIds: readonly string[];
  /** Qualified ids of directly required capabilities, in declared order. */
  readonly requires: readonly CapabilityId[];
  readonly publicSafe: boolean;
  readonly scopedBy?: CapabilityScope;
  /** Use in another plugin's `requires`. */
  readonly ref: CapabilityRef;
}

const CAPABILITY_KEY_PATTERN = /^[a-z][a-zA-Z0-9-]*$/;

/**
 * Define a plugin's capabilities. Keys become the local part of the id
 * (`<pluginId>.<key>`) and must match `/^[a-z][a-zA-Z0-9-]*$/` (no dots).
 *
 * Export the result from the plugin's `*-common` package and register it from
 * the backend with `env.registerCapabilities(Object.values(...))`.
 *
 * @example
 * ```ts
 * export const incidentCapabilities = defineCapabilities({
 *   plugin: pluginMetadata,
 *   capabilities: {
 *     view: {
 *       title: "View incidents",
 *       description: "See incidents, their updates and history.",
 *       level: "view",
 *       rules: [incidentAccess.incident.read],
 *       requires: [catalogCapabilities.viewSystems.ref],
 *       publicSafe: true,
 *     },
 *     respond: {
 *       title: "Respond to incidents",
 *       description: "Declare incidents, post updates and resolve them.",
 *       level: "operate",
 *       rules: [incidentAccess.incident.operate],
 *       requires: ["view"],
 *     },
 *   },
 * });
 * ```
 */
export function defineCapabilities<LocalKey extends string>({
  plugin,
  capabilities,
}: {
  plugin: Pick<PluginMetadata, "pluginId" | "title">;
  capabilities: Record<LocalKey, CapabilityInput<LocalKey>>;
}): Record<LocalKey, CapabilityDefinition> {
  const pluginId = declaringPluginId({ plugin, what: "defineCapabilities", args: { capabilities } });
  const result = {} as Record<LocalKey, CapabilityDefinition>;
  for (const key of Object.keys(capabilities) as LocalKey[]) {
    if (!CAPABILITY_KEY_PATTERN.test(key)) {
      throw pluginError({ code: "CSP301", message: `Invalid capability key "${key}" in plugin "${pluginId}": use letters, digits and hyphens, starting with a lowercase letter (no dots).` });
    }
    const input = capabilities[key];
    const id = `${pluginId}.${key}` as CapabilityId;
    const requires = (input.requires ?? []).map((required) =>
      typeof required === "string"
        ? (`${pluginId}.${required}` as CapabilityId)
        : required.capabilityId,
    );
    result[key] = {
      id,
      pluginId,
      pluginTitle: plugin.title,
      ...(input.group === undefined ? {} : { group: resolveText(input.group) }),
      key,
      title: resolveText(input.title),
      description: resolveText(input.description),
      level: input.level,
      rules: input.rules,
      // A rule is qualified by ITS OWN plugin, which may differ from the
      // capability's plugin.
      ruleIds: input.rules.map((rule) => rule.qualifiedId),
      requires,
      publicSafe: input.publicSafe ?? false,
      scopedBy: input.scopedBy,
      ref: { capabilityId: id },
    };
  }
  return result;
}

// =============================================================================
// REGISTRY HELPERS (pure)
// =============================================================================

/** A set of capabilities, as a list or an id-keyed map. */
export type CapabilityRegistry =
  | readonly CapabilityDefinition[]
  | ReadonlyMap<string, CapabilityDefinition>;

function toMap({
  registry,
}: {
  registry: CapabilityRegistry;
}): ReadonlyMap<string, CapabilityDefinition> {
  if (registry instanceof Map) return registry;
  const map = new Map<string, CapabilityDefinition>();
  for (const capability of registry as readonly CapabilityDefinition[]) {
    if (!map.has(capability.id)) map.set(capability.id, capability);
  }
  return map;
}

/**
 * The transitive closure of `ids` over `requires`, dependencies first.
 * Deterministic: requested ids are visited in sorted order, `requires` in
 * declared order, and each capability appears once, after everything it needs.
 * Ids not in the registry are returned in `unknown` (and skipped), never thrown.
 */
export function resolveCapabilityClosure({
  ids,
  registry,
}: {
  ids: readonly string[];
  registry: CapabilityRegistry;
}): { capabilities: CapabilityDefinition[]; unknown: string[] } {
  const map = toMap({ registry });
  const visited = new Set<string>();
  const ordered: CapabilityDefinition[] = [];
  const unknown = new Set<string>();

  const visit = (id: string): void => {
    if (visited.has(id)) return;
    visited.add(id);
    const capability = map.get(id);
    if (!capability) {
      unknown.add(id);
      return;
    }
    for (const required of capability.requires) visit(required);
    ordered.push(capability);
  };

  for (const id of [...new Set(ids)].toSorted()) visit(id);
  return { capabilities: ordered, unknown: [...unknown].toSorted() };
}

/** The union of the qualified rule ids of the closure of `ids`, sorted. */
export function rulesForCapabilities({
  ids,
  registry,
}: {
  ids: readonly string[];
  registry: CapabilityRegistry;
}): string[] {
  const { capabilities } = resolveCapabilityClosure({ ids, registry });
  const rules = new Set<string>();
  for (const capability of capabilities) {
    for (const ruleId of capability.ruleIds) rules.add(ruleId);
  }
  return [...rules].toSorted();
}

export type CapabilityIssueCode =
  | "duplicate-id"
  | "missing-title"
  | "missing-plugin-title"
  | "missing-description"
  | "unknown-requires"
  | "requires-cycle"
  | "requires-higher-level"
  | "rule-claimed-twice"
  | "public-safe-requires-unsafe";

/** One problem in a capability registry, with where it is and how to fix it. */
export interface CapabilityIssue {
  code: CapabilityIssueCode;
  /** The capability the issue is about. */
  capabilityId: string;
  message: string;
  fix: string;
}

/**
 * Check a whole registry and return EVERY issue at once (never stops at the
 * first): duplicate ids, missing title/description, `requires` that name an
 * unknown capability, cycles, a requirement on a higher level, a rule claimed by
 * two capabilities, and a `publicSafe` capability requiring a non-`publicSafe`
 * one (it would let the Anonymous role reach unsafe access).
 */
export function validateCapabilityRegistry({
  capabilities,
}: {
  capabilities: readonly CapabilityDefinition[];
}): CapabilityIssue[] {
  const issues: CapabilityIssue[] = [];
  const byId = new Map<string, CapabilityDefinition>();

  for (const capability of capabilities) {
    if (byId.has(capability.id)) {
      issues.push({
        code: "duplicate-id",
        capabilityId: capability.id,
        message: `Capability "${capability.id}" is defined more than once.`,
        fix: "Give each capability a unique key within its plugin.",
      });
      continue;
    }
    byId.set(capability.id, capability);
  }

  const ruleOwner = new Map<string, string>();
  for (const capability of byId.values()) {
    if (capability.title.trim() === "") {
      issues.push({
        code: "missing-title",
        capabilityId: capability.id,
        message: `Capability "${capability.id}" has no title.`,
        fix: "Add a short sentence-case title, e.g. \"Respond to incidents\".",
      });
    }
    if ((capability.pluginTitle ?? "").trim() === "") {
      issues.push({
        code: "missing-plugin-title",
        capabilityId: capability.id,
        message: `Plugin "${capability.pluginId}" (capability "${capability.id}") has no display title.`,
        fix: "Add a sentence-case `title` (e.g. \"Health checks\") to the plugin's definePluginMetadata call.",
      });
    }
    if (capability.description.trim() === "") {
      issues.push({
        code: "missing-description",
        capabilityId: capability.id,
        message: `Capability "${capability.id}" has no description.`,
        fix: "Add one or two sentences saying what holding it lets someone do.",
      });
    }

    for (const requiredId of capability.requires) {
      const required = byId.get(requiredId);
      if (!required) {
        issues.push({
          code: "unknown-requires",
          capabilityId: capability.id,
          message: `Capability "${capability.id}" requires "${requiredId}", which is not defined.`,
          fix: "Fix the key or ref, or define the missing capability.",
        });
        continue;
      }
      if (
        CAPABILITY_LEVEL_RANK[required.level] >
        CAPABILITY_LEVEL_RANK[capability.level]
      ) {
        issues.push({
          code: "requires-higher-level",
          capabilityId: capability.id,
          message: `Capability "${capability.id}" (${capability.level}) requires "${requiredId}" (${required.level}), a higher level.`,
          fix: "A capability may only require capabilities of the same or a lower level; presets would otherwise be incomplete.",
        });
      }
      if (capability.publicSafe && !required.publicSafe) {
        issues.push({
          code: "public-safe-requires-unsafe",
          capabilityId: capability.id,
          message: `Public-safe capability "${capability.id}" requires "${requiredId}", which is not public-safe.`,
          fix: "Make the required capability publicSafe too, or drop publicSafe here.",
        });
      }
    }

    for (const ruleId of capability.ruleIds) {
      const owner = ruleOwner.get(ruleId);
      if (owner !== undefined && owner !== capability.id) {
        issues.push({
          code: "rule-claimed-twice",
          capabilityId: capability.id,
          message: `Rule "${ruleId}" is claimed by both "${owner}" and "${capability.id}".`,
          fix: "Every rule belongs to exactly one capability; remove it from one of them.",
        });
      } else {
        ruleOwner.set(ruleId, capability.id);
      }
    }
  }

  issues.push(...findCycles({ byId }));
  return issues;
}

/** Report each `requires` cycle once, on its lexicographically smallest member. */
function findCycles({
  byId,
}: {
  byId: ReadonlyMap<string, CapabilityDefinition>;
}): CapabilityIssue[] {
  const issues: CapabilityIssue[] = [];
  const done = new Set<string>();
  const reported = new Set<string>();

  const walk = (id: string, stack: string[]): void => {
    const onStack = stack.indexOf(id);
    if (onStack !== -1) {
      const cycle = stack.slice(onStack);
      const anchor = [...cycle].toSorted()[0] ?? id;
      if (!reported.has(anchor)) {
        reported.add(anchor);
        issues.push({
          code: "requires-cycle",
          capabilityId: anchor,
          message: `Capabilities require each other in a cycle: ${[...cycle, id].join(" -> ")}.`,
          fix: "Break the cycle: a capability may only require ones that do not (transitively) require it.",
        });
      }
      return;
    }
    if (done.has(id)) return;
    const capability = byId.get(id);
    if (!capability) return;
    for (const required of capability.requires) walk(required, [...stack, id]);
    done.add(id);
  };

  for (const id of [...byId.keys()].toSorted()) walk(id, []);
  return issues;
}

// =============================================================================
// PRESETS
// =============================================================================

/** The fixed built-in role ids. */
export const PRESET_ROLE_IDS = ["viewer", "responder", "editor", "admin"] as const;
export type PresetRoleId = (typeof PRESET_ROLE_IDS)[number];

export interface PresetRole {
  id: PresetRoleId;
  /** The highest capability level the preset includes (cumulative). */
  level: CapabilityLevel;
  title: string;
  description: string;
}

/** The built-in presets. Cumulative: each includes every lower level. */
export const PRESET_ROLES: readonly PresetRole[] = [
  {
    id: "viewer",
    level: "view",
    title: "Viewer",
    description:
      "Can see systems and what runs on them: health, incidents, maintenance, SLOs, dashboards, status pages, logs, metrics and traces. Cannot change anything, and cannot see users, roles, teams or platform settings.",
  },
  {
    id: "responder",
    level: "operate",
    title: "Responder",
    description:
      "Everything a Viewer can do, plus acting on existing things: acknowledge problems, respond to incidents and maintenances, pause and resume health checks, run automations, mute anomalies and log patterns.",
  },
  {
    id: "editor",
    level: "edit",
    title: "Editor",
    description:
      "Everything a Responder can do, plus creating and changing configuration: systems, health checks, SLOs, dashboards, automations, streams and status pages. Cannot publish status pages, manage users, roles or secrets, or change platform settings.",
  },
  {
    id: "admin",
    level: "admin",
    title: "Admin",
    description:
      "Full access to everything: users, roles and teams, secrets, publishing status pages, integrations, GitOps, notifications and platform settings.",
  },
];

/**
 * The capabilities of the cumulative preset for `level` (Viewer = all `view`,
 * Responder = view + operate, Editor = view + operate + edit, Admin = `*`),
 * expanded over `requires`. `wildcard` is true only for `admin`, which is stored
 * as the wildcard rule `*` rather than a list.
 */
export function presetForLevel({
  level,
  registry,
}: {
  level: CapabilityLevel;
  registry: CapabilityRegistry;
}): { level: CapabilityLevel; wildcard: boolean; capabilityIds: string[] } {
  const map = toMap({ registry });
  const maxRank = CAPABILITY_LEVEL_RANK[level];
  const picked = [...map.values()]
    .filter((capability) => CAPABILITY_LEVEL_RANK[capability.level] <= maxRank)
    .map((capability) => capability.id);
  const { capabilities } = resolveCapabilityClosure({ ids: picked, registry });
  return {
    level,
    wildcard: level === "admin",
    capabilityIds: capabilities.map((capability) => capability.id).toSorted(),
  };
}

// =============================================================================
// DEFAULT CAPABILITIES FOR A RESOURCE
// =============================================================================

function camelCase({ noun }: { noun: string }): string {
  return noun.replaceAll(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
}

/**
 * The capabilities a resource gets when its plugin declares none for it: one
 * per declared level (`<noun>View`, `<noun>Operate`, `<noun>Manage`), chained
 * with `requires` (manage needs operate needs view). They make a freshly
 * scaffolded plugin's rules reachable (grantable, in the Viewer / Responder /
 * Editor presets) without any hand-written capability.
 *
 * Levels map `read` to `view`, `operate` to `operate` and `manage` to `edit`
 * (configuration changes; `admin` needs a judgment call, so declare your own
 * capability for delete / publish / settings). A public `read` rule makes the
 * view capability `publicSafe`.
 *
 * Plugins that declare their own capabilities for a resource's rules keep them:
 * the backend only derives defaults for rules no declared capability claims
 * (see `env.registerResource`).
 */
export function deriveResourceCapabilities({
  pluginMetadata,
  resource,
}: {
  pluginMetadata: Pick<PluginMetadata, "pluginId" | "title">;
  resource: {
    noun: string;
    labelPlural: string;
    rules: {
      read: AccessRule;
      operate?: AccessRule;
      manage: AccessRule;
    };
  };
}): CapabilityDefinition[] {
  const base = camelCase({ noun: resource.noun });
  const plural = resource.labelPlural.toLowerCase();
  const viewKey = `${base}View`;
  const operateKey = `${base}Operate`;
  const manageKey = `${base}Manage`;
  const { rules } = resource;
  const definitions: Record<string, CapabilityInput> = {
    [viewKey]: {
      title: `View ${plural}`,
      description: `See ${plural}.`,
      level: "view",
      rules: [rules.read],
      publicSafe: rules.read.isPublic === true,
    },
    ...(rules.operate
      ? {
          [operateKey]: {
            title: `Operate ${plural}`,
            description: `Act on existing ${plural} without changing their configuration.`,
            level: "operate" as const,
            rules: [rules.operate],
            requires: [viewKey],
          },
        }
      : {}),
    [manageKey]: {
      title: `Manage ${plural}`,
      description: `Create, change and delete ${plural}.`,
      level: "edit",
      rules: [rules.manage],
      requires: [rules.operate ? operateKey : viewKey],
    },
  };
  return Object.values(defineCapabilities({
    plugin: pluginMetadata,
    capabilities: definitions,
  }));
}
