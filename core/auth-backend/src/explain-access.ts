import {
  evaluateAccess,
  hasPrivateMarker,
  hasTeamRole,
  inheritedRoleSatisfies,
  isPrivateObject,
  isRuleGranted,
  teamRolesSatisfying,
  type CapabilityDefinition,
  type InheritanceKind,
  type ObjectAccessAction,
  type ObjectTuple,
  type TeamRole,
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

function describeGrantingRoles({
  principal,
  ruleId,
}: {
  principal: ExplainedPrincipal;
  ruleId: string;
}): { label: string; detail: string } {
  const names = rolesGrantingRule({ principal, ruleId });
  const wildcard = principal.roles.some(
    (r) => names.includes(r.name) && r.rules.includes("*"),
  );
  const label = `Role ${names.join(", ")}`;
  return {
    label,
    detail: wildcard
      ? `${label} grants every rule, including ${ruleId}.`
      : `${label} grants ${ruleId}.`,
  };
}

const noMissing = undefined;

/** The grant-the-rule option, with the guest wording when it is the guest. */
function globalRuleOption({
  principal,
  ruleId,
  ruleTitle,
}: {
  principal: ExplainedPrincipal;
  ruleId: string;
  ruleTitle?: string;
}): { label: string; detail: string } {
  const what = ruleTitle ? `"${ruleTitle}" (${ruleId})` : ruleId;
  if (principal.type === "guest") {
    return {
      label: "Grant it to guests",
      detail: `Add the capability that includes ${what} to the Anonymous role (only guest-safe capabilities can be granted to guests).`,
    };
  }
  if (principal.type === "role") {
    return {
      label: "Add it to the role",
      detail: `Add the capability that includes ${what} to ${principal.label}.`,
    };
  }
  return {
    label: "Grant it through a role",
    detail: `Give ${principal.label} a role that includes ${what} (add the capability to a custom role, or assign a preset that has it).`,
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
  teamNames,
}: {
  principal: ExplainedPrincipal;
  object: ExplainObject;
  action: ObjectAccessAction;
  /** The object's own global rule for this action (`share` maps to manage). */
  ruleId: string;
  ruleTitle?: string;
  /** Names of teams that appear in tuples (for readable sentences). */
  teamNames: ReadonlyMap<string, string>;
}): ExplainAccessOutput {
  const teamIds = new Set(principal.teams.map((t) => t.id));
  const teamName = (id: string) => teamNames.get(id) ?? id;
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
          detail: `${object.label} is configuration of ${object.inherited.parents.length} systems; ${action} needs a ${ROLE_LABEL[minimumRoleFor({ action })]} role (or higher) on every one of them. Missing on: ${missing.map((p) => p.name).join(", ")}.`,
        });
      }
    }
  }

  // The global path (a role holding the object's rule on a non-private object).
  if (rulesHeld && !isPrivate) {
    if (principal.type === "guest") {
      sources.push({
        kind: "public",
        label: "Guest access",
        detail: `The Anonymous role grants ${ruleId} and ${object.label} is not private.`,
      });
    } else {
      const granted = describeGrantingRoles({ principal, ruleId });
      sources.push({
        kind: "role",
        label: granted.label,
        detail: `${granted.detail} ${object.label} is not private, so the rule applies to it.`,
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
        ? `${object.label} is private: only teams with a role on it can reach it, whatever rules a role grants.`
        : `${object.label} is attached only to private systems, so it is private to their teams: only teams with a role on one of them can reach it, whatever rules a role grants.`,
    });
  }
  if (!allowed) {
    if (!rulesHeld && !isPrivate && principal.type !== "team") {
      blockers.push({
        kind: "missing-rule",
        label: `Missing ${ruleId}`,
        detail: `No role of ${principal.label} grants ${ruleId}.`,
      });
    }
    if (principal.type === "team") {
      blockers.push({
        kind: "no-role",
        label: "No team role",
        detail: `${principal.label} has no role satisfying ${action} on ${object.label}${object.inherited ? " or on a system it is attached to" : ""}.`,
      });
    } else if (principal.teams.length === 0) {
      if (isPrivate || principal.type === "user" || principal.type === "application") {
        blockers.push({
          kind: "no-role",
          label: "Not in a team with a role",
          detail: `${principal.label} is in no team, so no team role can apply.`,
        });
      }
    } else {
      blockers.push({
        kind: "no-role",
        label: "No team role",
        detail: `None of ${principal.label}'s teams (${principal.teams.map((t) => t.name).join(", ")}) has a role satisfying ${action} on ${object.label}${object.inherited ? " or on a system it is attached to" : ""}.`,
      });
    }
  }

  const summary = allowed
    ? `${principal.label} can ${action} ${object.label}: ${sources[0]?.detail ?? "allowed."}`
    : `${principal.label} cannot ${action} ${object.label}: ${blockers[0]?.detail ?? "no role grants it."}`;

  if (allowed) {
    return { allowed, summary, sources, blockers, missing: noMissing };
  }

  // Cheapest fix first: a narrow team role on exactly what is needed, then the
  // broad global rule (which cannot help for a private object).
  const options: Array<{ label: string; detail: string }> = [];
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
    options.push(globalRuleOption({ principal, ruleId, ruleTitle }));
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
}: {
  principal: ExplainedPrincipal;
  ruleId: string;
  ruleTitle?: string;
}): ExplainAccessOutput {
  if (principal.type === "team") {
    return {
      allowed: false,
      summary: `${principal.label} cannot use ${ruleId}: teams hold roles on resources, not rules.`,
      sources: [],
      blockers: [
        {
          kind: "other",
          label: "Teams hold no global rules",
          detail: `A team's access is its role on resources (and what is attached to them); ${ruleId} is a global rule granted through a role.`,
        },
      ],
      missing: {
        cheapestFix: `Give a role that includes ${ruleId} to the people who need it; team roles cannot grant a global rule.`,
        options: [
          {
            label: "Grant it through a role",
            detail: `Give a role that includes ${ruleId} to the team's members.`,
          },
        ],
      },
    };
  }
  const held = rolesGrantingRule({ principal, ruleId }).length > 0;
  if (held) {
    const granted = describeGrantingRoles({ principal, ruleId });
    return {
      allowed: true,
      summary: `${principal.label} holds ${ruleId}: ${granted.detail}`,
      sources: [
        {
          kind: principal.type === "guest" ? "public" : "role",
          label: granted.label,
          detail: granted.detail,
        },
      ],
      blockers: [],
    };
  }
  const option = globalRuleOption({ principal, ruleId, ruleTitle });
  return {
    allowed: false,
    summary: `${principal.label} cannot use ${ruleId}: no role grants it.`,
    sources: [],
    blockers: [
      {
        kind: "missing-rule",
        label: `Missing ${ruleId}`,
        detail: `No role of ${principal.label} grants ${ruleId}.`,
      },
    ],
    missing: { cheapestFix: option.detail, options: [option] },
  };
}

/** Explain whether the principal can hold a capability (all of its rules). */
export function explainCapability({
  principal,
  capability,
}: {
  principal: ExplainedPrincipal;
  capability: CapabilityDefinition;
}): ExplainAccessOutput {
  if (principal.type === "team") {
    return {
      allowed: false,
      summary: `${principal.label} cannot hold "${capability.title}": teams hold roles on resources, not capabilities.`,
      sources: [],
      blockers: [
        {
          kind: "other",
          label: "Teams hold no capabilities",
          detail:
            "Capabilities are granted through roles. A team's access is its role on resources (and what is attached to them).",
        },
      ],
      missing: {
        cheapestFix: `Give the team's members a role that includes "${capability.title}".`,
        options: [
          {
            label: "Grant it through a role",
            detail: `Give the team's members a role that includes "${capability.title}".`,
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
      label: "Not guest-safe",
      detail: `"${capability.title}" is not guest-safe, so the Anonymous role cannot hold it.`,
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
      summary: `${principal.label} holds "${capability.title}": ${label} grants all of its rules.`,
      sources: [
        {
          kind: principal.type === "guest" ? "public" : "role",
          label,
          detail: `${label} grants ${capability.ruleIds.join(", ")}.`,
        },
      ],
      blockers: [],
    };
  }
  if (missingRules.length > 0) {
    blockers.push({
      kind: "missing-rule",
      label: `Missing ${missingRules.join(", ")}`,
      detail: `No role of ${principal.label} grants ${missingRules.join(", ")}, which "${capability.title}" includes.`,
    });
  }
  const options =
    principal.type === "guest" && !capability.publicSafe
      ? [
          {
            label: "Not available to guests",
            detail: `"${capability.title}" cannot be granted to guests. Give the person an account and a role that includes it instead.`,
          },
        ]
      : principal.type === "role"
        ? [
            {
              label: "Add it to the role",
              detail: `Add "${capability.title}" (${capability.id}) to ${principal.label}.`,
            },
          ]
        : [
            {
              label: "Add it to a custom role",
              detail: `Add "${capability.title}" (${capability.id}) to a custom role ${principal.label} holds.`,
            },
            {
              label: "Assign a preset that includes it",
              detail: `Assign the preset role that covers ${capability.level}-level capabilities (Viewer view, Responder operate, Editor edit, Admin admin).`,
            },
          ];
  return {
    allowed: false,
    summary: `${principal.label} cannot hold "${capability.title}": ${blockers[0]!.detail}`,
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
  /** Display title of a rule (its description), when known. */
  ruleTitle(args: { ruleId: string }): string | undefined;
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
      summary: `Guests cannot call ${procedure.name}: it needs a signed-in caller.`,
      sources: [],
      blockers: [
        {
          kind: "other",
          label: "Sign-in required",
          detail: `${procedure.name} is not a public procedure, so guests are rejected before any rule is checked.`,
        },
      ],
      missing: {
        cheapestFix: "Sign in with an account that holds the access this needs.",
        options: [
          {
            label: "Sign in",
            detail: "Guests can only call public procedures; sign in with an account.",
          },
        ],
      },
    };
  }
  const gate = procedure.gate;
  if (procedure.ruleIds.length === 0 || !gate) {
    return {
      allowed: true,
      summary: `${principal.label} can ${subject}: it needs no access rule.`,
      sources: [
        {
          kind: "role",
          label: "No rule needed",
          detail: `${procedure.name} declares no access rule; any caller it accepts may use it (it may still narrow results to what the caller can see).`,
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
      const creator = await loaders.hasAnyTypeGrant({
        objectType: gate.objectType,
        action: "manage",
        includeCreator: true,
      });
      main = creator
        ? {
            allowed: true,
            summary: `${principal.label} can ${subject}: a team may create ${gate.objectType}.`,
            sources: [
              {
                kind: "team",
                label: "Team create grant",
                detail: `A team of ${principal.label} holds the create capability for ${gate.objectType}.`,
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
            summary: `${principal.label} can ${subject}: a team holds a role on ${gate.objectType}.`,
            sources: [
              {
                kind: "team",
                label: "Team role",
                detail: `A team of ${principal.label} holds a role satisfying ${gate.action} on at least one ${gate.objectType} (or on a system it attaches to).`,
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
      });
    }
  }
  return combineExplanations({
    principal,
    parts: [main, ...extraRules],
    subject,
  });
}
