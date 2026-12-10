import type { PluginMetadata } from "./plugin-metadata";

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
 * Configuration for instance-level (team-based) access control.
 * Specifies how to extract resource IDs from requests or responses.
 */
export interface InstanceAccessConfig {
  /**
   * Explicit opt-out of instance (team) scoping: this endpoint is INTENTIONALLY
   * gated only by its global access rule, with no per-resource team check.
   *
   * This exists so the boot validator can tell "the author forgot to scope a
   * team-scopable endpoint" (a fail-open hazard) from "the author deliberately
   * left it global". An endpoint whose access rule names a team-scopable resource
   * type MUST declare exactly one instanceAccess mode — `idParam`/`listKey`/
   * `recordKey`/`create` to scope it, or `global: true` to assert it is meant to
   * be unscoped. `global` is mutually exclusive with the other modes.
   */
  global?: boolean;

  /**
   * Scope this endpoint by access to a PARENT resource type (a cross-plugin,
   * single-hop delegation) instead of by grants on this endpoint's own resource
   * type. Use this for "for-system" reads: "you may see incidents/maintenances/
   * SLOs/health for system X iff you may see system X". BOTH checks apply:
   *
   * 1. The endpoint's OWN `access` rule: held globally (anonymous: via the
   *    Anonymous role), OR - real users and applications only - satisfied by a
   *    TEAM grant on EVERY parent at the action the rule's level maps to (see
   *    {@link teamActionForLevel}): a team that can read system S may read S's
   *    incidents, a team that can manage S may do manage-level things on S's
   *    attached data.
   * 2. The per-resource decision against the parent (e.g. `catalog.system`) at
   *    `action`.
   *
   * The parent's own grants and its global rule (`{resourceType}.{action}`) are
   * consulted via the same auth engine used for native scoping, so a team grant
   * on the parent system flows through. Exactly one of `idParam` / `recordKey`
   * is set (pre-check vs post-filter); `parentScope` is itself one top-level
   * mode (mutually exclusive with idParam/listKey/recordKey/create/global).
   */
  parentScope?: {
    /** Qualified parent resource type, e.g. "catalog.system". */
    resourceType: string;
    /** Required access level on the parent. Defaults to "read". */
    action?: TeamAccessAction;
    /**
     * Single/multi pre-check: input path to the parent id, or an array of parent
     * ids (dot notation). The caller must have `action` access to ALL of them or
     * the call is denied (403).
     */
    idParam?: string;
    /**
     * Bulk post-filter: output key holding a `Record<parentId, data>`; keys the
     * caller cannot access are stripped (and a categorically-unauthorized caller
     * gets a 403 rather than a silently-empty record), exactly like `recordKey`
     * but evaluated against the parent type.
     */
    recordKey?: string;
  };

  /**
   * For single-resource endpoints: parameter path in request input to extract resource ID.
   * Uses dot notation for nested params (e.g., "params.systemId").
   */
  idParam?: string;

  /**
   * For bulk WRITE endpoints that act on an ARRAY of resource ids (mass delete /
   * mass resolve). Unlike `idParam` (a single pre-check that THROWS on the first
   * unauthorized id) and `listKey`/`recordKey` (post-filters that run AFTER the
   * handler has already mutated everything = fail-open for a write), this is a
   * PRE-handler partition: the middleware resolves the id array at
   * `input[idsParam]`, splits it into the caller's manageable subset (global rule
   * OR per-id team grant) and the denied remainder, and exposes both to the
   * handler via `context.bulkAccess[idsParam]` as
   * `{ authorizedIds, deniedIds }`. The handler MUST mutate only `authorizedIds`
   * and report `deniedIds` as forbidden, so an unauthorized id is never acted on
   * and the batch reports per-id partial success. Team-scoped callers (a grant,
   * no global rule) are NOT rejected up front — they simply receive only their
   * granted ids. Fails CLOSED: an S2S error yields an empty authorized subset.
   */
  bulkManage?: {
    /**
     * Input path (dot notation) to the array of resource ids to authorize.
     * The value may be a single string or a string array; it is resolved the
     * same way as `create.parent.idParam`.
     */
    idsParam: string;
  };

  /**
   * For list endpoints: key in response object containing the array to filter.
   * When set, post-filters results based on team grants.
   * Example: "systems" for response { systems: [...] }
   */
  listKey?: string;

  /**
   * For bulk record endpoints: key in response containing a Record<resourceId, data>.
   * When set, post-filters the record keys based on team grants.
   * Example: "statuses" for response { statuses: { [systemId]: {...} } }
   */
  recordKey?: string;

  /**
   * For CREATE endpoints: marks the procedure as creating a new resource of the
   * rule's resource type. The middleware then (1) authorizes the create via the
   * auth service — allowing a team member who holds a create-capability grant
   * (not just a global-manage holder) through, resolving the owning team or
   * throwing FORBIDDEN / OWNER_TEAM_REQUIRED — and (2) after the handler
   * succeeds, writes the owning-team grant for the newly-created resource id.
   *
   * Because creation has no pre-existing resource id, this is the only mode
   * that resolves its id from the RESPONSE (idField) rather than the request.
   */
  create?: {
    /**
     * Input path carrying the optional requested owning-team id. Default "teamId".
     */
    teamIdParam?: string;
    /**
     * Response path carrying the created resource's id (used to write the owner
     * grant). Default "id".
     */
    idField?: string;
    /**
     * Optional PARENT gate: authorize the create by MANAGE access on a parent
     * resource instead of (or in addition to) a per-type create-capability
     * grant. For example, an incident "for a system" can be created by anyone
     * who can manage that system. `resourceType` is the qualified parent type
     * (e.g. "catalog.system"); `idParam` is the input path to the parent id, or
     * an array of parent ids (the caller must be able to manage ALL of them).
     * When the parent check passes, the per-type create-capability is not
     * required; the result is still globally readable.
     */
    parent?: {
      resourceType: string;
      idParam: string;
    };
    /**
     * Optional SIBLING gate: authorize the create when the caller holds a
     * `creator` (create-capability) grant on ANY of these other qualified types,
     * in addition to this type's own creator grant. Type-scoped, NOT instance-
     * scoped: unlike `parent` (which needs a parent id in the payload and checks
     * MANAGE on that instance), this needs no id and checks only the type-level
     * `creator` capability. Use for sibling self-service, e.g. "a caller who may
     * create `catalog.system` may also create `catalog.group` / `catalog.environment`".
     * When a sibling capability matches, the per-type create-capability is not
     * required; the owning team is still resolved (teamIdParam / membership), and
     * the result is still globally readable.
     */
    alsoAcceptCreatorOf?: string[];
  };

  /**
   * Type-level capability gate for endpoints that have NO instance to scope on
   * but ARE a dependency of a team-scopable surface: catalogs, editor utilities,
   * "list the strategy/collector types" helpers. Authorizes the caller when they
   * hold the rule's GLOBAL access rule OR ANY team grant of the rule's resource
   * type - a `viewer`/`editor`/`owner` grant on any instance, OR a `creator`
   * (create-capability) grant so a team member who may CREATE the type can open
   * the authoring UI before they own a single instance.
   *
   * This is the correct mode for the "team manager needs a global-only utility
   * endpoint" case (see `.claude/rules/rlac.md`): `global: true` would fail-open
   * for global-rule holders yet 403 the team-scoped manager who legitimately
   * needs it. Mutually exclusive with all the other modes and with `global`.
   * `action` defaults to the access rule's own level (`read`/`manage`).
   */
  typeScoped?: {
    /** Required capability level. Defaults to the access rule's own level. */
    action?: TeamAccessAction;
  };

  /**
   * Scope this endpoint by access to the object NAMED BY THE INPUT - both its
   * TYPE and its id come from the request body. Unlike `idParam` (whose resource
   * TYPE is fixed from the access rule's `resource`), this is for the rare
   * GENERIC-over-type endpoints that administer access on any resource type
   * (e.g. the relation-tuple writes `writeRelation` / `removeRelation` /
   * `setObjectPublic`).
   *
   * The endpoint's own `access` rule stays the GLOBAL admin OR-override (exactly
   * as `idParam` treats its rule's qualified id): a caller holding that rule (or
   * `*`) is allowed outright. Otherwise the per-object decision derives the
   * object's OWN global rule as `${objectType}.${action}` (the RLAC keying
   * convention already used by `create.parent`) and consults team grants via the
   * same auth engine (`auth.check`). Team-private objects are respected: the
   * global path is closed for them, so only a granted team (or the admin
   * override) qualifies. Fail-closed when the params do not resolve.
   *
   * Mutually exclusive with all other modes and with `global`.
   */
  objectRef?: {
    /** Input path to the object TYPE, e.g. "objectType". */
    typeParam: string;
    /** Input path to the object id, e.g. "objectId". */
    idParam: string;
    /**
     * Required action on the referenced object. Defaults to "manage". `share`
     * is the owner-only act of granting other teams access (the relation
     * writes use it); the object's global rule for it is its `manage` rule.
     */
    action?: TeamAccessAction | "share";
  };
}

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
   * AI output ("Health check", "Status page", "SLO"). Declare it once on the
   * resource (`defineResource(..., { label })`); the
   * Teams UI, the grant lists and the orphan-grant labels all read it through
   * `auth.getResourceKinds`. Without it the kind falls back to a humanized
   * resource noun.
   */
  readonly resourceLabel?: string;

  /** Plural of {@link resourceLabel}; defaults to the label plus "s". */
  readonly resourceLabelPlural?: string;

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
   * Instance-level (team-based) access configuration.
   * If defined, the middleware will check team grants for specific resource instances.
   * If undefined, only global access is checked.
   */
  readonly instanceAccess?: InstanceAccessConfig;
}

/**
 * Creates a fully-qualified access rule ID by prefixing the rule's ID with the plugin ID.
 *
 * This is the canonical way to construct namespaced access rule IDs for authorization checks.
 * The function ensures consistent formatting across all access-related operations.
 *
 * @param pluginMetadata - The plugin metadata containing the pluginId
 * @param rule - The access rule object containing the local access rule ID
 * @returns The fully-qualified access rule ID (e.g., "catalog.system.read")
 *
 * @example
 * ```typescript
 * import { qualifyAccessRuleId } from "@checkstack/common";
 * import { pluginMetadata } from "./plugin-metadata";
 * import { catalogAccess } from "./access";
 *
 * const qualifiedId = qualifyAccessRuleId(pluginMetadata, catalogAccess.systems.read);
 * // Returns: "catalog.system.read"
 * ```
 */
export function qualifyAccessRuleId(
  pluginMetadata: Pick<PluginMetadata, "pluginId">,
  rule: Pick<AccessRule, "id">,
): string {
  return `${pluginMetadata.pluginId}.${rule.id}`;
}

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
    throw new Error(
      `Invalid ${what} "${noun}" in plugin "${pluginId}": use lowercase letters, digits and hyphens, starting with a letter (no dots; the plugin id is added for you).`,
    );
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
 * export const queueSettingsRead = defineAccessRule(pluginMetadata, {
 *   resource: "queue",
 *   level: "read",
 *   description: "Read queue settings",
 * });
 * ```
 */
export function defineAccessRule(
  pluginMetadata: Pick<PluginMetadata, "pluginId">,
  {
    resource,
    level,
    description,
    isPublic,
    label,
    labelPlural,
  }: {
    /** The noun, e.g. "queue" or "publication". */
    resource: string;
    level: AccessLevel;
    /** Human-readable description of what this rule allows. */
    description: string;
    /** Whether this rule is granted to anonymous/public users ("anonymous" role). */
    isPublic?: boolean;
    /** Singular sentence-case noun shown in "who can change this" text. */
    label?: string;
    /** Plural of `label`; defaults to the label plus "s". */
    labelPlural?: string;
  },
): AccessRule {
  return {
    id: `${resource}.${level}`,
    resource,
    resourceLabel: label,
    resourceLabelPlural: labelPlural,
    level,
    description,
    pluginId: pluginMetadata.pluginId,
    isPublic,
    instanceAccess: undefined,
  };
}

/** One level of a resource: what holding it allows. */
export interface ResourceLevelConfig {
  /** Human-readable description of what this access level allows. */
  description: string;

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
  read: AccessRule;
  manage: AccessRule;
} & (Levels extends { operate: ResourceLevelConfig }
  ? { operate: AccessRule }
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
  readonly allRules: readonly AccessRule[];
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
 * export const incident = defineResource(pluginMetadata, "incident", {
 *   label: "Incident",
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
  pluginMetadata: Pick<PluginMetadata, "pluginId">,
  noun: string,
  {
    label,
    labelPlural,
    levels,
  }: {
    /** Singular sentence-case name of the resource type, e.g. "Health check". */
    label: string;
    /** Plural of `label`; defaults to the label plus "s". */
    labelPlural?: string;
    levels: Levels;
  },
): ResourceDefinition<Levels> {
  const { pluginId } = pluginMetadata;
  assertNoun({ pluginId, noun, what: "resource noun" });
  const plural = labelPlural ?? `${label}s`;
  const make = (level: AccessLevel, config: ResourceLevelConfig): AccessRule =>
    defineAccessRule(pluginMetadata, {
      resource: noun,
      level,
      description: config.description,
      isPublic: config.isPublic,
      label,
      labelPlural: plural,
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
    label,
    labelPlural: plural,
    rules,
    allRules: operate ? [read, operate, manage] : [read, manage],
  };
}
