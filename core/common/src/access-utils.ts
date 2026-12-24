import { declaringPluginId } from "./plugin-arguments";
import { pluginError } from "./plugin-errors";
import type { PluginMetadata } from "./plugin-metadata";
import { resolveText, type Text } from "./text";

// =============================================================================
// UNIFIED ACCESS CONTROL
// =============================================================================

/**
 * The rule levels, ordered `read < operate < manage`. A grant of a higher level
 * of the same `<pluginId>.<resource>` implies every lower level (see
 * {@link isRuleGranted}). `operate` covers acting on existing things without
 * changing configuration (acknowledge, run now, pause, post an update).
 */
export const ACCESS_LEVELS = ["read", "operate", "manage"] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

/**
 * How a procedure scopes its access rule to INSTANCES (team grants). A
 * discriminated union on `by`: exactly one mode per procedure, so an illegal
 * combination does not compile. Resource types are the branded
 * {@link ResourceType} minted by `defineResource`.
 *
 * - `global`: the deliberate "not team-scoped" marker (only the global rule).
 * - `id`: pre-check the caller's grant on the resource named by `param`.
 * - `listFilter`: a LIST; the middleware resolves the caller's read scope and
 *   the handler applies it to its database query (`readScopeOf(context)`).
 * - `record`: post-filter a `Record<resourceId, data>` output at `key`.
 * - `create`: authorize a create and write the owning-team grant.
 * - `parent` / `parentRecord`: authorize by access to a PARENT resource.
 * - `bulk`: pre-partition an id array into authorized / denied ids.
 * - `type`: any team grant of the rule's type (no-instance utility endpoints).
 * - `object`: the object (type AND id) is named by the input.
 */
export type InstanceAccess =
  | { readonly by: "global" }
  | { readonly by: "id"; readonly idParam: string }
  | { readonly by: "listFilter" }
  | { readonly by: "record"; readonly key: string }
  | {
      readonly by: "create";
      /** Input path of the optional owning-team id. Default "teamId". */
      readonly teamIdParam?: string;
      /** Output path of the created id. Default "id". */
      readonly idField?: string;
      /** Also authorize by access on a parent INSTANCE named in the input. */
      readonly parent?: { readonly type: ResourceType; readonly idParam: string };
      /** Also accept a type-level `creator` grant on these sibling types. */
      readonly alsoAcceptCreatorOf?: readonly ResourceType[];
    }
  | {
      readonly by: "parent";
      readonly type: ResourceType;
      /** Required level on the parent. Defaults to "read". */
      readonly action?: TeamAccessAction;
      /** Input path to the parent id (or array of ids). */
      readonly idParam: string;
    }
  | {
      readonly by: "parentRecord";
      readonly type: ResourceType;
      readonly action?: TeamAccessAction;
      /** Output key of a `Record<parentId, data>`; unreadable keys are stripped. */
      readonly key: string;
    }
  | { readonly by: "bulk"; readonly idsParam: string }
  | { readonly by: "type"; readonly action?: TeamAccessAction }
  | {
      readonly by: "object";
      readonly typeParam: string;
      readonly idParam: string;
      readonly action?: TeamAccessAction | "share";
    };

/** Every `by` discriminant. */
export type InstanceAccessMode = InstanceAccess["by"];

/**
 * An Access Rule defines WHO can do WHAT to WHICH resources.
 * This is the fundamental building block of the unified access control system.
 * Declare rules with {@link defineResource} (a team-scopable resource) or
 * {@link defineAccessRule} (a single rule that is not tied to one).
 */
export interface AccessRule {
  /**
   * Unique identifier for this rule (e.g., "system.read").
   * Auto-generated from resource + level.
   * This is used as the access rule ID when checking user access rules.
   */
  readonly id: string;

  /**
   * The resource domain (e.g., "system", "healthcheck", "incident").
   * Combined with pluginId to create fully-qualified type for team access checks.
   */
  readonly resource: string;

  /**
   * Singular, sentence-case name of the resource TYPE people see in the UI and
   * AI output ("Health check", "Status page", "SLO"). REQUIRED: declare it
   * once on the resource (`defineResource(..., { label })`) or on the rule
   * (`defineAccessRule(..., { label })`); the Teams UI, the grant lists and the
   * orphan-grant labels all read it through `auth.getResourceKinds`. There is
   * no fallback derived from the resource id.
   */
  readonly resourceLabel: string;

  /**
   * Plural of {@link resourceLabel} ("Escalation policies"). REQUIRED: code
   * cannot build a plural ("policys", "statuss").
   */
  readonly resourceLabelPlural: string;

  /**
   * The id of the plugin that OWNS this rule. REQUIRED: granted access-rule ids
   * are stored fully-qualified as `{pluginId}.{id}` (e.g. `incident.incident.read`)
   * so the same short id from two plugins never collides, and access checks ONLY
   * ever compare the qualified form. There is intentionally NO unqualified
   * fallback - matching a bare id would be a privilege-escalation flaw across
   * plugins. Set by the *-common access definitions via `pluginMetadata.pluginId`.
   */
  readonly pluginId: string;

  /**
   * The fully-qualified id (`<pluginId>.<resource>.<level>`), what grants and
   * checks are stored and compared as. Derived once in `defineAccessRule`.
   */
  readonly qualifiedId: string;

  /**
   * The access level this rule grants: "read" or "manage".
   * Directly maps to canRead/canManage in team grants.
   */
  readonly level: AccessLevel;

  /**
   * Human-readable description of what this rule allows.
   */
  readonly description: string;

  /**
   * Whether this rule is granted to anonymous/public users ("anonymous" role).
   */
  readonly isPublic?: boolean;

  /**
   * Set by {@link defineResource}: the rule guards objects teams can be granted
   * access to one by one. A procedure using such a rule MUST declare its
   * `instanceAccess` (enforced by `proc()` at compile time).
   */
  readonly teamScopable?: true;
}

/** A rule minted by {@link defineResource} (team-scopable). */
export type ResourceAccessRule = AccessRule & { readonly teamScopable: true };

/**
 * A plugin-qualified resource type id, e.g. `"catalog.system"` - the key under
 * which a resource's relation-tuple grants are stored, and the value the
 * team-capability APIs (`useProcedureAccess`, `useCanAccessType`,
 * `useResourceAccess`, a route's `manageCapability`) expect.
 *
 * Nominal on purpose: a plain string is NOT assignable here, so capability call
 * sites must reference a resource's `type` (minted only by {@link defineResource})
 * rather than hand-writing `"catalog.system"`, and a typo fails typecheck.
 */
export type ResourceType = string & { readonly __resourceType: unique symbol };

/**
 * Brand a qualified resource type string owned by a DOMAIN plugin (for example
 * `"catalog.system"`) from a PLATFORM package that must not import that domain
 * plugin's `*-common` (dependency direction). Use it exactly once per foreign
 * type, in the platform package's own `access.ts`; everywhere a domain package
 * can import the owner's `*-common`, use the owner's `*ResourceTypes` instead.
 */
export function foreignResourceType({
  qualified,
}: {
  qualified: string;
}): ResourceType {
  return qualified as ResourceType;
}

/** Rank of each level: a higher rank implies every lower one. */
const LEVEL_RANK: Record<AccessLevel, number> = {
  read: 0,
  operate: 1,
  manage: 2,
};

function isAccessLevel(value: string): value is AccessLevel {
  return Object.hasOwn(LEVEL_RANK, value);
}

/**
 * Split a qualified rule id (`<pluginId>.<resource>.<level>`) into the
 * `<pluginId>.<resource>` prefix and its level. Returns undefined when the id
 * does not end in a known level (it then only ever matches exactly).
 */
export function parseQualifiedRuleId({
  qualifiedId,
}: {
  qualifiedId: string;
}): { prefix: string; level: AccessLevel } | undefined {
  const dot = qualifiedId.lastIndexOf(".");
  if (dot <= 0) return undefined;
  const level = qualifiedId.slice(dot + 1);
  if (!isAccessLevel(level)) return undefined;
  return { prefix: qualifiedId.slice(0, dot), level };
}

/**
 * The actions team (per-resource) grants express: `read` (viewer and up),
 * `operate` (responder and up) and `manage` (editor and up). It is the same
 * ladder as the rule levels, so a rule's level IS the team action it needs.
 */
export type TeamAccessAction = AccessLevel;

/**
 * Map a rule level to the team-grant action it needs: `read` needs a viewer
 * (or higher) role, `operate` a responder (or higher), `manage` an editor (or
 * owner).
 */
export function teamActionForLevel({
  level,
}: {
  level: AccessLevel;
}): TeamAccessAction {
  return level;
}

/**
 * THE rule check. Returns true when `granted` (fully-qualified rule ids, possibly
 * containing the wildcard `*`) satisfies `rule`: the caller holds `*`, the exact
 * qualified id, or a HIGHER level of the same `<pluginId>.<resource>` (so
 * `x.y.manage` implies `x.y.operate` and `x.y.read`, `x.y.operate` implies
 * `x.y.read`). Matching is only ever on the qualified form, never a bare id, so
 * one plugin's grant can never satisfy another plugin's identically-named rule.
 *
 * Every backend and frontend rule check must go through this function.
 */
export function isRuleGranted({
  granted,
  rule,
}: {
  granted: readonly string[];
  rule: string | Pick<AccessRule, "id" | "pluginId">;
}): boolean {
  const qualifiedId =
    typeof rule === "string" ? rule : `${rule.pluginId}.${rule.id}`;
  if (granted.includes("*")) return true;
  if (granted.includes(qualifiedId)) return true;
  const parsed = parseQualifiedRuleId({ qualifiedId });
  if (!parsed) return false;
  const needed = LEVEL_RANK[parsed.level];
  for (const level of ACCESS_LEVELS) {
    if (LEVEL_RANK[level] > needed && granted.includes(`${parsed.prefix}.${level}`)) {
      return true;
    }
  }
  return false;
}

/**
 * Thin wrapper over {@link isRuleGranted} for call sites that hold an
 * {@link AccessRule}: the `useAccess` API and the sidebar delegate here so nav
 * visibility always matches page accessibility.
 */
export function isAccessRuleSatisfied(
  grantedRuleIds: readonly string[],
  rule: Pick<AccessRule, "id" | "resource" | "level" | "pluginId">,
): boolean {
  return isRuleGranted({ granted: grantedRuleIds, rule });
}

function isAccessRuleValue(value: unknown): value is AccessRule {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record["id"] === "string" &&
    typeof record["pluginId"] === "string" &&
    typeof record["resource"] === "string" &&
    typeof record["level"] === "string"
  );
}

/**
 * Every access rule inside an access record, in declaration order, so a plugin
 * that only has plain rules registers them without hand-listing:
 * `env.registerAccessRules(flattenAccessRules(queueAccess))`. Walks nested
 * objects (`{ settings: { read, manage } }`) and ignores everything else.
 * Do NOT pass a record that also holds a resource's rules: `registerResource`
 * registers those itself and a rule must be registered once.
 */
export function flattenAccessRules(record: object): AccessRule[] {
  const found: AccessRule[] = [];
  const seen = new Set<unknown>();
  const visit = (value: unknown): void => {
    if (typeof value !== "object" || value === null || seen.has(value)) return;
    seen.add(value);
    if (isAccessRuleValue(value)) {
      found.push(value);
      return;
    }
    for (const child of Object.values(value)) visit(child);
  };
  visit(record);
  return found;
}

const NOUN_PATTERN =/^[a-z][a-z0-9-]*$/;

function assertNoun({
  pluginId,
  noun,
  what,
}: {
  pluginId: string;
  noun: string;
  what: string;
}): void {
  if (!NOUN_PATTERN.test(noun)) {
    throw pluginError({ code: "CSP301", message: `Invalid ${what} "${noun}" in plugin "${pluginId}": use lowercase letters, digits and hyphens, starting with a letter (no dots; the plugin id is added for you).` });
  }
}

/**
 * Creates ONE access rule that is not tied to a team-scopable resource: a
 * settings page, an admin surface, a "view published" public read. Its id is
 * `<resource>.<level>` and, once registered, the qualified id
 * `<pluginId>.<resource>.<level>`.
 *
 * Use {@link defineResource} instead when the rule guards objects that teams
 * can be granted access to one by one (an incident, a health check, ...).
 *
 * Instance (team) scoping is NOT configured here: it is declared per procedure
 * via `proc({ instanceAccess })`, the single source of truth.
 *
 * @example
 * ```typescript
 * export const queueSettingsRead = defineAccessRule({
 *   plugin: pluginMetadata,
 *   resource: "queue", label: "Queue setting", labelPlural: "Queue settings",
 *   level: "read",
 *   description: "Read queue settings",
 * });
 * ```
 */
export function defineAccessRule(
  {
    plugin,
    resource,
    level,
    description,
    isPublic,
    label,
    labelPlural,
  }: {
    plugin: Pick<PluginMetadata, "pluginId">;
    /** The noun, e.g. "queue" or "publication". */
    resource: string;
    level: AccessLevel;
    /** Human-readable description of what this rule allows. */
    description: Text;
    /** Whether this rule is granted to anonymous/public users ("anonymous" role). */
    isPublic?: boolean;
    /** Singular sentence-case name of the resource type ("Queue setting"), shown in "who can change this" text. REQUIRED. */
    label: Text;
    /** Plural of `label` ("Queue settings"). REQUIRED. */
    labelPlural: Text;
  },
): AccessRule {
  const pluginId = declaringPluginId({
    plugin,
    what: "defineAccessRule",
    args: { resource, level, label, labelPlural, description },
  });
  return {
    id: `${resource}.${level}`,
    qualifiedId: `${pluginId}.${resource}.${level}`,
    resource,
    resourceLabel: resolveText(label),
    resourceLabelPlural: resolveText(labelPlural),
    level,
    description: resolveText(description),
    pluginId,
    isPublic,
  };
}

/** One level of a resource: what holding it allows. */
export interface ResourceLevelConfig {
  /** Human-readable description of what this access level allows. */
  description: Text;

  /** Whether this rule is granted to anonymous/public users ("anonymous" role). */
  isPublic?: boolean;
}

/** The levels of a resource: `read` and `manage` always, `operate` optionally. */
export interface ResourceLevels {
  read: ResourceLevelConfig;
  /**
   * Actions on an existing object that do not change configuration
   * (acknowledge, run now, pause, post an update, mute). `manage` implies
   * `operate`, which implies `read`.
   */
  operate?: ResourceLevelConfig;
  manage: ResourceLevelConfig;
}

/** The rules a resource defines, one per declared level. */
export type ResourceRules<Levels extends ResourceLevels> = {
  read: ResourceAccessRule;
  manage: ResourceAccessRule;
} & (Levels extends { operate: ResourceLevelConfig }
  ? { operate: ResourceAccessRule }
  : Record<never, never>);

/**
 * A team-scopable resource: ONE declaration that yields its resource type, its
 * access rules and the list to register. Built with {@link defineResource}.
 */
export interface ResourceDefinition<
  Levels extends ResourceLevels = ResourceLevels,
> {
  /** The owning plugin's id. */
  readonly pluginId: string;
  /** The noun the rule ids are built from (`<noun>.<level>`). */
  readonly noun: string;
  /**
   * The plugin-qualified resource type (`<pluginId>.<noun>`): the key team
   * grants are stored under. Branded, so only a definition can mint one; use it
   * at every capability call site, resolver and inheritance registration.
   */
  readonly type: ResourceType;
  /** Singular sentence-case name ("Health check"). */
  readonly label: string;
  /** Plural of `label` ("Health checks"). */
  readonly labelPlural: string;
  /** The rules, keyed by level. */
  readonly rules: ResourceRules<Levels>;
  /** Every rule, lowest level first. Backends register this; never hand-list rules. */
  readonly allRules: readonly ResourceAccessRule[];
}

/**
 * Declare a team-scopable resource: the single place its noun, label, levels,
 * rules and resource type come from. The resource type is
 * `<pluginId>.<noun>` BY CONSTRUCTION, so the type the frontend gates on and
 * the type the backend writes grants under can never drift apart.
 *
 * Export the result from your `*-common` package; register it from the backend
 * with `env.registerResource(resource, ...)`.
 *
 * @example
 * ```typescript
 * export const incident = defineResource({
 *   plugin: pluginMetadata,
 *   id: "incident",
 *   label: "Incident",
 *   labelPlural: "Incidents",
 *   levels: {
 *     read: { description: "View incidents", isPublic: true },
 *     operate: { description: "Respond to incidents" },
 *     manage: { description: "Edit any incident, delete, bulk actions" },
 *   },
 * });
 *
 * incident.type;        // "incident.incident" (branded ResourceType)
 * incident.rules.read;  // use in proc({ access: [incident.rules.read] })
 * incident.allRules;    // [read, operate, manage]
 * ```
 */
export function defineResource<const Levels extends ResourceLevels>(
  {
    plugin,
    id: noun,
    label,
    labelPlural,
    levels,
  }: {
    plugin: Pick<PluginMetadata, "pluginId">;
    /** The noun the rule ids and the resource type are built from (`<pluginId>.<id>`). */
    id: string;
    /** Singular sentence-case name of the resource type, e.g. "Health check". */
    label: Text;
    /** Plural of `label`, e.g. "Health checks" or "Escalation policies". REQUIRED. */
    labelPlural: Text;
    levels: Levels;
  },
): ResourceDefinition<Levels> {
  const pluginId = declaringPluginId({
    plugin,
    what: "defineResource",
    args: { id: noun, label, labelPlural, levels },
  });
  assertNoun({ pluginId, noun, what: "resource noun" });
  const plural = resolveText(labelPlural);
  const make = (
    level: AccessLevel,
    config: ResourceLevelConfig,
  ): ResourceAccessRule => ({
    ...defineAccessRule({
      plugin,
      resource: noun,
      level,
      description: config.description,
      isPublic: config.isPublic,
      label,
      labelPlural: plural,
    }),
    teamScopable: true,
  });
  const read = make("read", levels.read);
  const manage = make("manage", levels.manage);
  const operate = levels.operate ? make("operate", levels.operate) : undefined;
  const rules = {
    read,
    ...(operate ? { operate } : {}),
    manage,
  } as ResourceRules<Levels>;
  return {
    pluginId,
    noun,
    // The sole place a ResourceType is minted: a plain `<pluginId>.<noun>`
    // string at runtime; the nominal brand is erased.
    type: `${pluginId}.${noun}` as ResourceType,
    label: resolveText(label),
    labelPlural: plural,
    rules,
    allRules: operate ? [read, operate, manage] : [read, manage],
  };
}
