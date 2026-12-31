import {
  evaluateAccess,
  hasPrivateMarker,
  hasTeamRole,
  inheritedRoleSatisfies,
  isPrivateObject,
  isRuleGranted,
  teamRolesSatisfying,
  PRESET_ROLES,
  type CapabilityDefinition,
  type InheritanceKind,
  type ObjectAccessAction,
  type ObjectTuple,
  type TeamRole,
  countLabel,
  unknownName,
} from "@checkstack/common";
import type {
  ExplainAccessOutput,
  ExplainBlocker,
  ExplainSource,
} from "@checkstack/auth-common";

/**
 * "Why can / can't this principal do that?" - the PURE tracing layer behind
 * `auth.explainAccess`.
 *
 * The verdict is NOT recomputed here: every explanation takes its `allowed` from
 * the same `evaluateAccess` the middleware's auth service runs, and only adds the
 * trace (which role, which team, which system, which private marker). A test
 * pins `allowed` to `evaluateAccess` over a grid of cases, so the explanation
 * can never disagree with the decision.
 */

/** The principal being explained, resolved to what grants it access. */
export interface ExplainedPrincipal {
  type: "user" | "application" | "guest" | "role" | "team";
  /** Short name for sentences: the user's name, "Guest", a role or team name. */
  label: string;
  /** The roles the principal holds, with the effective rules each grants. */
  roles: Array<{ id: string; name: string; rules: readonly string[] }>;
  /** The teams the principal is a member of (a `team` principal: just itself). */
  teams: Array<{ id: string; name: string }>;
}

const ROLE_LABEL: Record<TeamRole, string> = {
  viewer: "Viewer",
  responder: "Responder",
  editor: "Editor",
  owner: "Owner",
};

/** The team role a grant must give to satisfy `action`, lowest first. */
export function minimumRoleFor({
  action,
}: {
  action: ObjectAccessAction;
}): TeamRole {
  return teamRolesSatisfying({ action })[0] ?? "viewer";
}

function roleLabel({ relation }: { relation: string }): string {
  return ROLE_LABEL[relation as TeamRole] ?? relation;
}

/** All global rules of the principal (a `team` principal holds none). */
export function principalRules({
  principal,
}: {
  principal: ExplainedPrincipal;
}): string[] {
  if (principal.type === "team") return [];
  return [...new Set(principal.roles.flatMap((r) => r.rules))];
}

/** The names of the roles that grant `ruleId` (directly or through `*` / a higher level). */
export function rolesGrantingRule({
  principal,
  ruleId,
}: {
  principal: ExplainedPrincipal;
  ruleId: string;
}): string[] {
  if (principal.type === "team") return [];
  return principal.roles
    .filter((r) => isRuleGranted({ granted: r.rules, rule: ruleId }))
    .map((r) => r.name);
}

/**
 * What the explanation knows about a rule, so its advice can speak in
 * capabilities and guest goals instead of rule ids.
 */
export interface RuleContext {
  /** The rule's own title (its description). */
  title?: string;
  /** The capability that includes the rule, when one does. */
  capability?: {
    id: string;
    title: string;
    level?: string;
    publicSafe: boolean;
  };
  /** Titles of the guest goals (presets) that include the capability. */
  guestPresets?: string[];
}

/** The quoted human name of a permission, never a rule id. */
function permissionName({
  ruleTitle,
  ruleContext,
}: {
  ruleTitle?: string;
  ruleContext?: RuleContext;
}): string {
  const name = ruleContext?.capability?.title ?? ruleContext?.title ?? ruleTitle;
  return name ? `"${name}"` : "the required permission";
}

/** "... is not turned on for visitors" / "Alice has no role that includes ...". */
function lacksText({
  principal,
  name,
}: {
  principal: ExplainedPrincipal;
  name: string;
}): string {
  switch (principal.type) {
    case "guest": {
      return `${name} is not turned on for visitors who are not signed in.`;
    }
    case "role": {
      return `${principal.label} does not include ${name}.`;
    }
    default: {
      return `${principal.label} has no role that includes ${name}.`;
    }
  }
}

function presetForCapabilityLevel({
  level,
}: {
  level: string | undefined;
}): string | undefined {
  return PRESET_ROLES.find((p) => p.level === level)?.title;
}

function describeGrantingRoles({
  principal,
  ruleId,
  name,
}: {
  principal: ExplainedPrincipal;
  ruleId: string;
  name: string;
}): { label: string; detail: string; advanced: string } {
  const names = rolesGrantingRule({ principal, ruleId });
  const wildcard = principal.roles.some(
    (r) => names.includes(r.name) && r.rules.includes("*"),
  );
  const label = `Role ${names.join(", ")}`;
  return {
    label,
    detail: wildcard
      ? `${label} allows everything, so it includes ${name}.`
      : `${label} includes ${name}.`,
    advanced: wildcard
      ? `Granted by the wildcard rule * (covers ${ruleId}).`
      : `Rule ${ruleId}.`,
  };
}

const noMissing = undefined;

/**
 * The "make the permission available" option, worded for who the principal
 * is. Guests cannot hold roles: the fix is to enable the capability on Guest
 * access (when it is guest-safe) or to name the guest goal that includes it.
 */
function globalRuleOption({
  principal,
  ruleId,
  ruleTitle,
  ruleContext,
}: {
  principal: ExplainedPrincipal;
  ruleId: string;
  ruleTitle?: string;
  ruleContext?: RuleContext;
}): { label: string; detail: string; advanced: string } {
  const name = permissionName({ ruleTitle, ruleContext });
  const capability = ruleContext?.capability;
  const advanced = `Rule ${ruleId}${capability ? ` in capability ${capability.id}` : ""}.`;
  if (principal.type === "guest") {
    if (capability && !capability.publicSafe) {
      return {
        label: "Not possible for visitors",
        detail: `Only people who are signed in may have ${name}. Give the person an account and a role that includes it.`,
        advanced,
      };
    }
    const presets = ruleContext?.guestPresets ?? [];
    const via =
      presets.length > 0
        ? ` The ${presets.length === 1 ? "choice" : "choices"} ${presets.map((p) => `"${p}"`).join(", ")} ${presets.length === 1 ? "includes" : "include"} it.`
        : "";
    return {
      label: "Turn it on for visitors",
      detail: `Turn on ${name} under Settings > Visitors.${via}`,
      advanced,
    };
  }
  if (principal.type === "role") {
    return {
      label: "Add it to the role",
      detail: `Add ${name} to ${principal.label}.`,
      advanced,
    };
  }
  const preset = presetForCapabilityLevel({ level: capability?.level });
  return {
    label: "Give a role that includes it",
    detail: `Give ${principal.label} a role that includes ${name}: add it to a role of theirs${preset ? `, or give them the ${preset} role, which includes it` : ""}.`,
    advanced,
  };
}

/** One object and what influences access to it. */
export interface ExplainObject {
  /** Qualified type, e.g. `incident.incident`. */
  objectType: string;
  objectId: string;
  /** Human name for sentences, e.g. `incident "Database down"`. */
  label: string;
  /** The object's own tuples (at least its private marker and team roles). */
  tuples: ObjectTuple[];
  /** The systems it is attached to, when its type inherits (with their tuples). */
  inherited?: {
    kind: InheritanceKind;
    parents: Array<{ id: string; name: string; tuples: ObjectTuple[] }>;
  };
}

/** Explain access to ONE object at one action. */
export function explainObjectAccess({
  principal,
  object,
  action,
  ruleId,
  ruleTitle,
  ruleContext,
  teamNames,
}: {
  principal: ExplainedPrincipal;
  object: ExplainObject;
  action: ObjectAccessAction;
  /** The object's own global rule for this action (`share` maps to manage). */
  ruleId: string;
  ruleTitle?: string;
  /** The capability and guest goals behind the rule, for advice wording. */
  ruleContext?: RuleContext;
  /** Names of teams that appear in tuples (for readable sentences). */
  teamNames: ReadonlyMap<string, string>;
}): ExplainAccessOutput {
  const teamIds = new Set(principal.teams.map((t) => t.id));
  const teamName = (id: string) => teamNames.get(id) ?? unknownName({ thing: "team" });
  const name = permissionName({ ruleTitle, ruleContext });
  const rulesHeld = rolesGrantingRule({ principal, ruleId }).length > 0;
  const inherited = object.inherited
    ? {
        kind: object.inherited.kind,
        parents: object.inherited.parents.map((p) => ({
          id: p.id,
          tuples: p.tuples,
        })),
      }
    : undefined;

  const allowed = evaluateAccess({
    tuples: object.tuples,
    userTeamIds: [...teamIds],
    action,
    hasGlobalAccess: rulesHeld,
    inherited,
  });
  const isPrivate = isPrivateObject({ tuples: object.tuples, inherited });

  const sources: ExplainSource[] = [];
  const blockers: ExplainBlocker[] = [];

  // Direct team roles on the object.
  const directRoles = object.tuples.filter(
    (t) =>
      t.subjectType === "team" &&
      teamIds.has(t.subjectId) &&
      teamRolesSatisfying({ action }).includes(t.relation as TeamRole),
  );
  for (const t of directRoles) {
    sources.push({
      kind: "team",
      label: `Team ${teamName(t.subjectId)}`,
      detail: `${teamName(t.subjectId)} is ${roleLabel({ relation: t.relation })} of ${object.label}, which allows ${action}.`,
    });
  }

  // Roles inherited through the attached systems.
  let inheritedSatisfied = false;
  if (object.inherited && object.inherited.parents.length > 0) {
    inheritedSatisfied = inheritedRoleSatisfies({
      inherited,
      teamIds,
      action,
    });
    const needsAll =
      object.inherited.kind === "configuration" && action !== "read";
    if (inheritedSatisfied) {
      for (const parent of object.inherited.parents) {
        for (const t of parent.tuples) {
          if (
            t.subjectType === "team" &&
            teamIds.has(t.subjectId) &&
            teamRolesSatisfying({ action }).includes(t.relation as TeamRole)
          ) {
            sources.push({
              kind: "inherited",
              label: `Team ${teamName(t.subjectId)} via ${parent.name}`,
              detail: `${teamName(t.subjectId)} is ${roleLabel({ relation: t.relation })} of system ${parent.name}, which ${object.label} is attached to (${needsAll ? "needed on every attached system" : "needed on any attached system"}).`,
            });
          }
        }
      }
    } else if (needsAll) {
      const missing = object.inherited.parents.filter(
        (p) => !hasTeamRole({ tuples: p.tuples, teamIds, action }),
      );
      const covered = object.inherited.parents.length - missing.length;
      if (covered > 0) {
        blockers.push({
          kind: "not-all-systems",
          label: "Needs the role on every attached system",
          detail: `${object.label} is configuration of ${countLabel({ count: object.inherited.parents.length, singular: "system" })}; ${action} needs a ${ROLE_LABEL[minimumRoleFor({ action })]} role (or higher) on every one of them. Missing on: ${missing.map((p) => p.name).join(", ")}.`,
        });
      }
    }
  }

  // The global path (a role holding the object's rule on a non-private object).
  if (rulesHeld && !isPrivate) {
    if (principal.type === "guest") {
      sources.push({
        kind: "public",
        label: "Visitors who are not signed in",
        detail: `${name} is turned on for visitors and ${object.label} is not private.`,
        advanced: `Rule ${ruleId}.`,
      });
    } else {
      const granted = describeGrantingRoles({ principal, ruleId, name });
      sources.push({
        kind: "role",
        label: granted.label,
        detail: `${granted.detail} ${object.label} is not private, so it applies to it.`,
        advanced: granted.advanced,
      });
    }
  }

  // What narrows or blocks.
  if (isPrivate) {
    const ownMarker = hasPrivateMarker({ tuples: object.tuples });
    blockers.push({
      kind: "private",
      label: "Private to its teams",
      detail: ownMarker
        ? `${object.label} is private: only teams with a role on it can reach it, whatever a role includes.`
        : `${object.label} is attached only to private systems, so it is private to their teams: only teams with a role on one of them can reach it, whatever a role includes.`,
    });
  }
  if (!allowed) {
    if (!rulesHeld && !isPrivate && principal.type !== "team") {
      blockers.push({
        kind: "missing-rule",
        label: `Missing ${name}`,
        detail: lacksText({ principal, name }),
        advanced: `Rule ${ruleId}.`,
      });
    }
    if (principal.type === "team") {
      blockers.push({
        kind: "no-role",
        label: "No team role",
        detail: `${principal.label} has no role that lets it ${action} ${object.label}${object.inherited ? " or on a system it is attached to" : ""}.`,
      });
    } else if (principal.teams.length === 0) {
      if (isPrivate || principal.type === "user" || principal.type === "application") {
        blockers.push({
          kind: "no-role",
          label: "Not in a team with a role",
          detail:
            principal.type === "guest" || principal.type === "role"
              ? `${principal.label} ${principal.type === "guest" ? "are" : "is"} never in a team, so no team role can apply.`
              : `${principal.label} is in no team, so no team role can apply.`,
        });
      }
    } else {
      blockers.push({
        kind: "no-role",
        label: "No team role",
        detail: `None of ${principal.label}'s teams (${principal.teams.map((t) => t.name).join(", ")}) has a role that lets it ${action} ${object.label}${object.inherited ? " or on a system it is attached to" : ""}.`,
      });
    }
  }

  const summary = allowed
    ? `${principal.label} can ${action} ${object.label}: ${sources[0]?.detail ?? "allowed."}`
    : `${principal.label} cannot ${action} ${object.label}: ${blockers[0]?.detail ?? "no role includes the permission."}`;

  if (allowed) {
    return { allowed, summary, sources, blockers, missing: noMissing };
  }

  // Cheapest fix first: a narrow team role on exactly what is needed, then the
  // broad global rule (which cannot help for a private object).
  const options: Array<{ label: string; detail: string; advanced?: string }> = [];
  const minRole = ROLE_LABEL[minimumRoleFor({ action })];
  const targetText = (() => {
    const parents = object.inherited?.parents ?? [];
    if (parents.length === 0) return object.label;
    const needsAll =
      object.inherited?.kind === "configuration" && action !== "read";
    if (needsAll) {
      return `every system ${object.label} is attached to (${parents.map((p) => p.name).join(", ")})`;
    }
    return `system ${parents[0]!.name} (one of the systems ${object.label} is attached to)`;
  })();
  const candidateTeams =
    principal.teams.length > 0
      ? principal.teams.slice(0, 3).map((t) => t.name)
      : [];
  for (const name of candidateTeams) {
    options.push({
      label: `Give team ${name} the ${minRole} role`,
      detail: `Give team ${name} the ${minRole} role (or higher) on ${targetText}.`,
    });
  }
  if (candidateTeams.length === 0 && principal.type !== "role" && principal.type !== "guest") {
    options.push({
      label: `Add ${principal.label} to a team with the ${minRole} role`,
      detail: `Add ${principal.label} to a team that is ${minRole} (or higher) of ${targetText}.`,
    });
  }
  if (!rulesHeld && !isPrivate && principal.type !== "team") {
    options.push(
      globalRuleOption({ principal, ruleId, ruleTitle, ruleContext }),
    );
  }
  if (options.length === 0 && principal.type === "guest") {
    options.push({
      label: "Make it not private",
      detail: `Visitors can never reach something private. Turn off "Private" so everyone who has ${name} can open it, or sign in with an account in a team that has a role on it.`,
    });
  }
  if (options.length === 0) {
    options.push({
      label: "Give a team a role",
      detail: `Give a team the ${minRole} role (or higher) on ${targetText}; ${principal.label} cannot reach it any other way.`,
    });
  }
  return {
    allowed,
    summary,
    sources,
    blockers,
    missing: { cheapestFix: options[0]!.detail, options },
  };
}

/** Explain whether the principal's roles hold ONE rule (no object involved). */
export function explainRuleHeld({
  principal,
  ruleId,
  ruleTitle,
  ruleContext,
}: {
  principal: ExplainedPrincipal;
  ruleId: string;
  ruleTitle?: string;
  ruleContext?: RuleContext;
}): ExplainAccessOutput {
  const name = permissionName({ ruleTitle, ruleContext });
  const advanced = `Rule ${ruleId}.`;
  if (principal.type === "team") {
    return {
      allowed: false,
      summary: `${principal.label} cannot use ${name}: a team can only work on the things it was given, it has no permissions of its own.`,
      sources: [],
      blockers: [
        {
          kind: "other",
          label: "Teams have no permissions of their own",
          detail: `A team can work on the things it was given and on what belongs to them. ${name} comes from a person's role.`,
          advanced,
        },
      ],
      missing: {
        cheapestFix: `Give the team's members a role that includes ${name}; a team role cannot give it.`,
        options: [
          {
            label: "Give its members a role that includes it",
            detail: `Give the team's members a role that includes ${name}.`,
            advanced,
          },
        ],
      },
    };
  }
  const held = rolesGrantingRule({ principal, ruleId }).length > 0;
  if (held) {
    const granted = describeGrantingRoles({ principal, ruleId, name });
    return {
      allowed: true,
      summary:
        principal.type === "guest"
          ? `Visitors can use ${name}: ${granted.detail}`
          : `${principal.label} can use ${name}: ${granted.detail}`,
      sources: [
        {
          kind: principal.type === "guest" ? "public" : "role",
          label: granted.label,
          detail: granted.detail,
          advanced: granted.advanced,
        },
      ],
      blockers: [],
    };
  }
  const option = globalRuleOption({ principal, ruleId, ruleTitle, ruleContext });
  return {
    allowed: false,
    summary: `${principal.label} cannot use ${name}: ${lacksText({ principal, name })}`,
    sources: [],
    blockers: [
      {
        kind: "missing-rule",
        label: `Missing ${name}`,
        detail: lacksText({ principal, name }),
        advanced,
      },
    ],
    missing: { cheapestFix: option.detail, options: [option] },
  };
}

/** Explain whether the principal can hold a capability (all of its rules). */
export function explainCapability({
  principal,
  capability,
  guestPresets = [],
}: {
  principal: ExplainedPrincipal;
  capability: CapabilityDefinition;
  /** Titles of the guest goals that include this capability. */
  guestPresets?: readonly string[];
}): ExplainAccessOutput {
  const ruleIdsAdvanced = `Capability ${capability.id}: ${capability.ruleIds.join(", ")}.`;
  if (principal.type === "team") {
    return {
      allowed: false,
      summary: `${principal.label} cannot have "${capability.title}": a team can only work on the things it was given, it has no permissions of its own.`,
      sources: [],
      blockers: [
        {
          kind: "other",
          label: "Teams have no permissions of their own",
          detail:
            "A team can work on the things it was given and on what belongs to them. This permission comes from a person's role.",
          advanced: ruleIdsAdvanced,
        },
      ],
      missing: {
        cheapestFix: `Give the team's members a role that includes "${capability.title}".`,
        options: [
          {
            label: "Give its members a role that includes it",
            detail: `Give the team's members a role that includes "${capability.title}".`,
            advanced: ruleIdsAdvanced,
          },
        ],
      },
    };
  }
  const missingRules = capability.ruleIds.filter(
    (ruleId) => rolesGrantingRule({ principal, ruleId }).length === 0,
  );
  const blockers: ExplainBlocker[] = [];
  if (principal.type === "guest" && !capability.publicSafe) {
    blockers.push({
      kind: "other",
      label: "Not possible for visitors",
      detail: `Only people who are signed in may have "${capability.title}".`,
      advanced: ruleIdsAdvanced,
    });
  }
  if (missingRules.length === 0 && blockers.length === 0) {
    const names = new Set<string>();
    for (const ruleId of capability.ruleIds) {
      for (const n of rolesGrantingRule({ principal, ruleId })) names.add(n);
    }
    const label = `Role ${[...names].join(", ")}`;
    return {
      allowed: true,
      summary:
        principal.type === "guest"
          ? `Visitors have "${capability.title}": everything it needs is turned on for them.`
          : `${principal.label} has "${capability.title}": ${label} includes everything it needs.`,
      sources: [
        {
          kind: principal.type === "guest" ? "public" : "role",
          label,
          detail: `${label} includes "${capability.title}".`,
          advanced: ruleIdsAdvanced,
        },
      ],
      blockers: [],
    };
  }
  if (missingRules.length > 0) {
    const name = `"${capability.title}"`;
    blockers.push({
      kind: "missing-rule",
      label: `Missing ${name}`,
      detail: lacksText({ principal, name }),
      advanced: `Missing rules: ${missingRules.join(", ")}.`,
    });
  }
  const option = globalRuleOption({
    principal,
    ruleId: capability.ruleIds[0] ?? capability.id,
    ruleContext: {
      capability: {
        id: capability.id,
        title: capability.title,
        level: capability.level,
        publicSafe: capability.publicSafe === true,
      },
      guestPresets: [...guestPresets],
    },
  });
  const options = [{ ...option, advanced: ruleIdsAdvanced }];
  return {
    allowed: false,
    summary: `${principal.label} cannot have "${capability.title}": ${blockers[0]!.detail}`,
    sources: [],
    blockers,
    missing: { cheapestFix: options[0]!.detail, options },
  };
}

/**
 * Combine explanations that must ALL hold (a procedure needs its rule AND
 * access to its parent): allowed only when every part is allowed; sources and
 * blockers are the union; the fix is the first denied part's.
 */
export function combineExplanations({
  principal,
  parts,
  subject,
}: {
  principal: ExplainedPrincipal;
  parts: ExplainAccessOutput[];
  subject: string;
}): ExplainAccessOutput {
  const allowed = parts.every((p) => p.allowed);
  const sources = parts.flatMap((p) => p.sources);
  const blockers = parts.flatMap((p) => p.blockers);
  const firstDenied = parts.find((p) => !p.allowed);
  if (allowed) {
    return {
      allowed,
      summary: `${principal.label} can ${subject}.`,
      sources,
      blockers,
    };
  }
  return {
    allowed,
    summary: `${principal.label} cannot ${subject}: ${firstDenied!.summary}`,
    sources,
    blockers,
    missing: firstDenied!.missing,
  };
}

/**
 * Whether `caller` may explain `principal`: always themselves; anyone else
 * needs `auth.roles.read` plus the read rule of the principal's type. Pure so
 * the delegation decision is unit tested (it is handler-enforced).
 */
export function canExplainPrincipal({
  callerId,
  callerRules,
  principal,
  isService,
}: {
  callerId: string | undefined;
  callerRules: readonly string[];
  principal: { type: string; id?: string };
  isService: boolean;
}): boolean {
  if (isService) return true;
  if (
    callerId &&
    (principal.type === "user" || principal.type === "application") &&
    principal.id === callerId
  ) {
    return true;
  }
  if (!isRuleGranted({ granted: callerRules, rule: "auth.roles.read" })) {
    return false;
  }
  switch (principal.type) {
    case "user":
    case "application": {
      return isRuleGranted({ granted: callerRules, rule: "auth.users.read" });
    }
    case "team": {
      return isRuleGranted({ granted: callerRules, rule: "auth.teams.read" });
    }
    default: {
      return true;
    }
  }
}

/** I/O the procedure explanation needs, injected so the dispatch stays pure. */
export interface ExplainLoaders {
  /** The object (own tuples, attached systems) behind an object-scoped check. */
  loadObject(args: {
    objectType: string;
    objectId: string;
  }): Promise<{ object: ExplainObject; teamNames: ReadonlyMap<string, string> }>;
  /** Does one of the principal's teams hold ANY grant of the type at `action`? */
  hasAnyTypeGrant(args: {
    objectType: string;
    action: "read" | "operate" | "manage";
    includeCreator: boolean;
  }): Promise<boolean>;
  /** May one of the principal's teams CREATE the type? */
  hasCreateGrant(args: { objectType: string }): Promise<boolean>;
  /** Display title of a rule (its description), when known. */
  ruleTitle(args: { ruleId: string }): string | undefined;
  /** The capability and guest goals behind a rule, for advice wording. */
  ruleContext?(args: { ruleId: string }): RuleContext | undefined;
}

/** The facts of a procedure the explanation needs (derived from its contract metadata). */
export interface ExplainProcedureFacts {
  /** `<plugin>.<procedure>` as asked. */
  name: string;
  userType: string;
  /** Qualified ids of every rule the procedure requires (`meta.access`). */
  ruleIds: string[];
  /** The classified gate (from `resolveProcedureGate`), absent when no rule. */
  gate?: {
    kind:
      | "open"
      | "recordScoped"
      | "global"
      | "idParam"
      | "create"
      | "typeScoped"
      | "parentScope";
    /** Qualified resource type the team check keys on. */
    objectType: string;
    action: "read" | "operate" | "manage";
    resourceId?: string;
    parent?: {
      /** Qualified id of the parent's global rule at `action`. */
      ruleId: string;
      action: "read" | "operate" | "manage";
      resourceId?: string;
    };
    parentType?: string;
    parentAction?: "read" | "operate" | "manage";
    /** Parent ids of a `create.parent` gate, resolved from the input. */
    parentIds?: string[];
    /** Sibling types whose create grant also authorizes this create. */
    alsoAcceptCreatorOf?: string[];
  };
}

/** Explain whether the principal can call a procedure (on an input). */
export async function explainProcedure({
  principal,
  procedure,
  loaders,
}: {
  principal: ExplainedPrincipal;
  procedure: ExplainProcedureFacts;
  loaders: ExplainLoaders;
}): Promise<ExplainAccessOutput> {
  const subject = `call ${procedure.name}`;
  if (principal.type === "guest" && procedure.userType !== "public") {
    return {
      allowed: false,
      summary: `Visitors cannot call ${procedure.name}: it needs a signed-in caller.`,
      sources: [],
      blockers: [
        {
          kind: "other",
          label: "Sign-in required",
          detail: `${procedure.name} is not a public procedure, so only people who are signed in can call it.`,
        },
      ],
      missing: {
        cheapestFix: "Sign in with an account that has the access this needs.",
        options: [
          {
            label: "Sign in",
            detail: "Visitors can only call public procedures; sign in with an account.",
          },
        ],
      },
    };
  }
  const gate = procedure.gate;
  if (procedure.ruleIds.length === 0 || !gate) {
    return {
      allowed: true,
      summary: `${principal.label} can ${subject}: it needs no permission.`,
      sources: [
        {
          kind: "role",
          label: "No permission needed",
          detail: `${procedure.name} needs no permission. The answer may still be limited to what the caller can see.`,
        },
      ],
      blockers: [],
    };
  }

  // Rules beyond the gate's own are plain global requirements.
  const gateRuleId = procedure.ruleIds[0]!;
  const extraRules = procedure.ruleIds.slice(1).map((ruleId) =>
    explainRuleHeld({
      principal,
      ruleId,
      ruleTitle: loaders.ruleTitle({ ruleId }),
      ruleContext: loaders.ruleContext?.({ ruleId }),
    }),
  );
  const gateRuleTitle = loaders.ruleTitle({ ruleId: gateRuleId });

  const objectPart = async ({
    objectType,
    objectId,
    action,
    ruleId,
  }: {
    objectType: string;
    objectId: string;
    action: "read" | "operate" | "manage";
    ruleId: string;
  }): Promise<ExplainAccessOutput> => {
    const { object, teamNames } = await loaders.loadObject({
      objectType,
      objectId,
    });
    return explainObjectAccess({
      principal,
      object,
      action,
      ruleId,
      ruleTitle: loaders.ruleTitle({ ruleId }),
      ruleContext: loaders.ruleContext?.({ ruleId }),
      teamNames,
    });
  };

  const noId = (what: string): ExplainAccessOutput => ({
    allowed: false,
    summary: `Pass the ${what} in the input to explain ${procedure.name}.`,
    sources: [],
    blockers: [
      {
        kind: "other",
        label: "Input needed",
        detail: `${procedure.name} acts on one object; give its id in \`input\` to see whether ${principal.label} may act on it.`,
      },
    ],
  });

  let main: ExplainAccessOutput;
  switch (gate.kind) {
    case "idParam": {
      main = gate.resourceId
        ? await objectPart({
            objectType: gate.objectType,
            objectId: gate.resourceId,
            action: gate.action,
            ruleId: gateRuleId,
          })
        : noId("object id");
      break;
    }
    case "parentScope": {
      if (!gate.parent?.resourceId) {
        main = noId("parent id");
        break;
      }
      const own = await objectPart({
        objectType: gate.objectType,
        objectId: gate.parent.resourceId,
        action: gate.action,
        ruleId: gateRuleId,
      });
      const parent = await objectPart({
        objectType: gate.objectType,
        objectId: gate.parent.resourceId,
        action: gate.parent.action,
        ruleId: gate.parent.ruleId,
      });
      main = combineExplanations({ principal, parts: [own, parent], subject });
      break;
    }
    case "create": {
      const rule = explainRuleHeld({
        principal,
        ruleId: gateRuleId,
        ruleTitle: gateRuleTitle,
        ruleContext: loaders.ruleContext?.({ ruleId: gateRuleId }),
      });
      if (rule.allowed) {
        main = rule;
        break;
      }
      const parentIds = gate.parentIds ?? [];
      if (gate.parentType && parentIds.length > 0 && gate.parentAction) {
        const parts = await Promise.all(
          parentIds.map((objectId) =>
            objectPart({
              objectType: gate.parentType!,
              objectId,
              action: gate.parentAction!,
              ruleId: `${gate.parentType}.${gate.parentAction}`,
            }),
          ),
        );
        const viaParent = combineExplanations({
          principal,
          parts,
          subject: `create for ${parentIds.length} system(s)`,
        });
        if (viaParent.allowed) {
          main = viaParent;
          break;
        }
      }
      // Only the right to create counts, as in `authorizeCreate`: a role on
      // an existing object grants no create.
      const creatorTypes = [gate.objectType, ...(gate.alsoAcceptCreatorOf ?? [])];
      let creator = false;
      for (const objectType of creatorTypes) {
        if (await loaders.hasCreateGrant({ objectType })) {
          creator = true;
          break;
        }
      }
      main = creator
        ? {
            allowed: true,
            summary: `${principal.label} can ${subject}: a team may create ${gate.objectType}.`,
            sources: [
              {
                kind: "team",
                label: "Team create grant",
                detail: `A team of ${principal.label} may create ${gate.objectType}.`,
              },
            ],
            blockers: [],
          }
        : rule;
      break;
    }
    case "typeScoped":
    case "open":
    case "recordScoped": {
      const rule = explainRuleHeld({
        principal,
        ruleId: gateRuleId,
        ruleTitle: gateRuleTitle,
        ruleContext: loaders.ruleContext?.({ ruleId: gateRuleId }),
      });
      if (rule.allowed) {
        main = rule;
        break;
      }
      const grant = await loaders.hasAnyTypeGrant({
        objectType: gate.objectType,
        action: gate.action,
        includeCreator: gate.kind === "typeScoped",
      });
      main = grant
        ? {
            allowed: true,
            summary: `${principal.label} can ${subject}: a team of theirs has a role on ${gate.objectType}.`,
            sources: [
              {
                kind: "team",
                label: "Team role",
                detail: `A team of ${principal.label} has a role that lets it ${gate.action} at least one ${gate.objectType} (or on a system it attaches to).`,
              },
            ],
            blockers: [],
          }
        : rule;
      break;
    }
    default: {
      main = explainRuleHeld({
        principal,
        ruleId: gateRuleId,
        ruleTitle: gateRuleTitle,
        ruleContext: loaders.ruleContext?.({ ruleId: gateRuleId }),
      });
    }
  }
  return combineExplanations({
    principal,
    parts: [main, ...extraRules],
    subject,
  });
}
