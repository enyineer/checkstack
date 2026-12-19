/**
 * "Can I call this?" for the reference page's "My access" filter and per-endpoint
 * badge. The verdict mirrors the backend's authorization exactly (the same
 * derived gate the frontend access hooks use), INCLUDING team scoping: a
 * team-scoped manager with no global rule is shown every endpoint they can call
 * on some instance, never only the ones a global rule unlocks.
 *
 * Pure so it is unit-tested for a global-rule holder, a team-grant-only user, a
 * creator grant and a user with neither.
 */
import { isRuleGranted } from "@checkstack/common";
import { z } from "zod";

export const TeamActionSchema = z.enum(["read", "operate", "manage"]);
export type TeamAction = z.infer<typeof TeamActionSchema>;

/**
 * The authorization gate of one endpoint, derived on the server from the
 * contract's `access` + `instanceAccess` (see `resolveProcedureGate`). Rule ids
 * are qualified (`plugin.rule`); types are qualified (`plugin.resource`).
 */
export const EndpointGateSchema = z.object({
  kind: z
    .enum(["none", "open", "global", "idParam", "create", "typeScoped", "parentScope", "recordScoped"])
    .describe(
      "none: no access rule. open: results are filtered to what the caller may see. global: the global rule only. idParam: a grant on the object. create: create capability. typeScoped: the rule or any team grant of the type. parentScope / recordScoped: access runs through a parent object (e.g. a system).",
    ),
  ruleId: z.string().optional().describe("Qualified access rule that grants it globally."),
  objectType: z.string().optional().describe("Qualified resource type team grants are keyed on."),
  action: TeamActionSchema.optional().describe("Team role level that satisfies the call."),
  parentRuleId: z.string().optional().describe("Global rule on the parent type that also grants a parent-gated create or call."),
  parentAction: TeamActionSchema.optional(),
  parentType: z.string().optional(),
  alsoAcceptCreatorOf: z.array(z.string()).optional().describe("Sibling types whose creator grant also allows a create."),
});
export type EndpointGate = z.infer<typeof EndpointGateSchema>;

/** What the signed-in caller holds, as the access queries return it. */
export interface CallerAccess {
  /** Global access rule ids granted to the caller (may include `*`). */
  grantedRules: readonly string[];
  /** Types the caller can create or manage any object of via a team (`myManageableTypes`). */
  manageableTypes: ReadonlySet<string>;
  /** Types the caller holds a team grant on at each role level (`myAccessibleTypes`, concrete objects). */
  accessibleTypes: Record<TeamAction, ReadonlySet<string>>;
}

export type AvailabilityVia =
  | "global-rule"
  | "team-grant"
  | "creator-grant"
  | "open"
  | "unrestricted";

export interface Availability {
  available: boolean;
  via?: AvailabilityVia;
  /** One sentence, shown on hover and in the endpoint's access section. */
  reason: string;
}

const NO_ACCESS: Availability = {
  available: false,
  reason: "You hold neither the global rule nor a team grant that allows this call.",
};

/** Whether `userType` can be used by the signed-in session at all. */
function sessionCanCall({ userType }: { userType: string }): Availability | undefined {
  if (userType === "service") {
    return {
      available: false,
      reason: "Backend-to-backend only; neither a session nor an application key can call it.",
    };
  }
  return undefined;
}

/**
 * Whether the signed-in caller can call an endpoint, on at least one object.
 * `userType: "user"` endpoints are available to a session (not to an
 * application key; the page says so separately).
 */
export function endpointAvailability({
  gate,
  userType,
  caller,
}: {
  gate: EndpointGate;
  userType: string;
  caller: CallerAccess;
}): Availability {
  const blocked = sessionCanCall({ userType });
  if (blocked) return blocked;
  if (gate.kind === "none") {
    return { available: true, via: "unrestricted", reason: "No access rule: any signed-in caller." };
  }
  if (gate.kind === "open") {
    return {
      available: true,
      via: "open",
      reason: "Open to you; the results are filtered to the objects you may see.",
    };
  }

  const holds = (ruleId: string | undefined): boolean =>
    ruleId !== undefined && isRuleGranted({ granted: caller.grantedRules, rule: ruleId });
  const ownGlobal = holds(gate.ruleId);
  const action: TeamAction = gate.action ?? "manage";
  const objectType = gate.objectType ?? "";
  const teamGrant = (type: string, level: TeamAction): boolean =>
    caller.accessibleTypes[level].has(type);

  const globalVerdict: Availability = {
    available: true,
    via: "global-rule",
    reason: `You hold the global rule \`${gate.ruleId}\`, which applies to every object.`,
  };
  const teamVerdict = (what: string): Availability => ({
    available: true,
    via: "team-grant",
    reason: `Through a team grant: ${what}`,
  });

  switch (gate.kind) {
    case "global": {
      return ownGlobal
        ? globalVerdict
        : {
            available: false,
            reason: `Requires the global rule \`${gate.ruleId}\`; team grants do not apply to this endpoint.`,
          };
    }
    case "idParam": {
      if (ownGlobal) return globalVerdict;
      return teamGrant(objectType, action)
        ? teamVerdict(`a ${action}-level role on at least one \`${objectType}\` you can call it on.`)
        : NO_ACCESS;
    }
    case "typeScoped": {
      if (ownGlobal) return globalVerdict;
      return caller.manageableTypes.has(objectType) || teamGrant(objectType, action)
        ? teamVerdict(`a team grant on \`${objectType}\`.`)
        : NO_ACCESS;
    }
    case "recordScoped": {
      if (ownGlobal) return globalVerdict;
      return teamGrant(objectType, action)
        ? teamVerdict(`a role on a \`${objectType}\` whose records it returns.`)
        : NO_ACCESS;
    }
    case "parentScope": {
      const parentGlobal = holds(gate.parentRuleId);
      const ownOk = ownGlobal || teamGrant(objectType, action);
      const parentLevel = gate.parentAction ?? "read";
      const parentOk = parentGlobal || teamGrant(objectType, parentLevel);
      if (ownOk && parentOk) {
        return ownGlobal && parentGlobal
          ? globalVerdict
          : teamVerdict(`a ${action}-level role on the parent \`${objectType}\`.`);
      }
      return NO_ACCESS;
    }
    case "create": {
      if (ownGlobal) return globalVerdict;
      if (holds(gate.parentRuleId)) {
        return {
          available: true,
          via: "global-rule",
          reason: `You hold the global rule \`${gate.parentRuleId}\` on the parent, which allows creating for it.`,
        };
      }
      if (caller.manageableTypes.has(objectType)) {
        return {
          available: true,
          via: "creator-grant",
          reason: `Through a team creator or manager grant on \`${objectType}\`.`,
        };
      }
      if ((gate.alsoAcceptCreatorOf ?? []).some((type) => caller.manageableTypes.has(type))) {
        return {
          available: true,
          via: "creator-grant",
          reason: "Through a team creator grant on a sibling type that also allows this create.",
        };
      }
      if (
        gate.parentType !== undefined &&
        teamGrant(gate.parentType, gate.parentAction ?? "manage")
      ) {
        return teamVerdict(`a ${gate.parentAction ?? "manage"}-level role on a parent \`${gate.parentType}\`.`);
      }
      return NO_ACCESS;
    }
    default: {
      return NO_ACCESS;
    }
  }
}
