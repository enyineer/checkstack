import {
  credentialCoversRule,
  listAccessibleInBatches,
  type AuthUser,
  type RealUser,
  type RpcClient,
} from "@checkstack/backend-api";
import {
  isAccessRuleSatisfied,
  qualifyResourceType,
  teamActionForLevel,
  type AccessRule,
} from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import type { TriageIssueDraft } from "@checkstack/triage-common";

/**
 * Reserved id of the guest principal. It never collides with a real user: user
 * ids are generated, and the guest is only ever built by
 * {@link createGuestPrincipal} from the Anonymous role's rules.
 */
export const GUEST_PRINCIPAL_ID = "anonymous";

/**
 * The principal an ANONYMOUS visitor reads the issue list as: the rules of the
 * Anonymous role and nothing else (no roles, no teams, no team grants). Every
 * gate treats it as non-team-capable, so a source is visible only when the
 * Anonymous role holds the source's own rule, and a system only when it is not
 * team-private (see the directory's `listReadableSystemIds`).
 */
export function createGuestPrincipal({
  accessRules,
}: {
  accessRules: readonly string[];
}): RealUser {
  return {
    type: "user",
    id: GUEST_PRINCIPAL_ID,
    accessRules: [...accessRules],
    roles: [],
    teamIds: [],
  };
}

/** Whether `principal` is the guest principal of an anonymous read. */
export function isGuestPrincipal(principal: AuthUser): boolean {
  return principal.type === "user" && principal.id === GUEST_PRINCIPAL_ID;
}

/**
 * The access-rule ids a principal holds, for a source's gate. Service
 * principals are trusted backend-to-backend callers (the RPC middleware skips
 * access-rule checks for them), so they hold the wildcard `*`.
 */
export function principalGrantedRuleIds(
  principal: AuthUser,
): readonly string[] {
  if (principal.type === "service") return ["*"];
  return principal.accessRules ?? [];
}

/**
 * Resolves which of `systemIds` (any instance ids of `resourceType`) a
 * principal may access, applying the SAME decision the RPC middleware makes for
 * list/record endpoints: team grants, plus (with `hasGlobalAccess`) everything
 * that is not private to a team the principal is not in.
 */
export interface SystemAccessResolver {
  accessibleSystemIds(args: {
    userId: string;
    userType: "user" | "application";
    resourceType: string;
    systemIds: string[];
    action: "read" | "operate" | "manage";
    hasGlobalAccess: boolean;
  }): Promise<string[]>;
  /**
   * Whether a non-global principal holds a team grant (direct, or inherited
   * through a parent system) on ANY object of `resourceType`. A source whose
   * current issues are all on objects the principal cannot see is still
   * readable for them (their own objects are simply clear), so it must not be
   * reported as "not visible to you". Optional: without it, such a source
   * counts as inaccessible (the conservative old behavior).
   */
  hasAnyAccess?(args: {
    userId: string;
    userType: "user" | "application";
    resourceType: string;
    action: "read" | "operate" | "manage";
  }): Promise<boolean>;
}

/** A {@link SystemAccessResolver} backed by auth's S2S `listAccessibleObjectIds`. */
export function createSystemAccessResolver(
  rpcClient: RpcClient,
): SystemAccessResolver {
  const authClient = rpcClient.forPlugin(AuthApi);
  /** What an anonymous visitor may see of a type: everything not team-private. */
  const publicIds = async (args: { resourceType: string; ids: string[] }) => {
    const hidden = new Set(
      await authClient.listPrivateObjectIds({ objectType: args.resourceType }),
    );
    return args.ids.filter((id) => !hidden.has(id));
  };
  return {
    accessibleSystemIds: ({
      userId,
      userType,
      resourceType,
      systemIds,
      action,
      hasGlobalAccess,
    }) => {
      // The guest is no account: it holds no grant, only the Anonymous role's rules.
      if (userId === GUEST_PRINCIPAL_ID) {
        return hasGlobalAccess
          ? publicIds({ resourceType, ids: systemIds })
          : Promise.resolve([]);
      }
      return listAccessibleInBatches({
        objectIds: systemIds,
        list: (objectIds) =>
          authClient.listAccessibleObjectIds({
            userId,
            userType,
            objectType: resourceType,
            objectIds,
            action,
            hasGlobalAccess,
          }),
      });
    },
    hasAnyAccess: async ({ userId, userType, resourceType, action }) => {
      const scope = await authClient.resolveReadScope({
        userId,
        userType,
        objectType: resourceType,
        action,
        hasGlobalAccess: false,
      });
      return scope.kind === "all" || scope.ids.length > 0;
    },
  };
}

/** One source's global result, ready to be gated. */
export interface GateInput {
  sourceId: string;
  accessRule: AccessRule;
  resourceType?: string;
  drafts: TriageIssueDraft[];
}

/** One source's gated result. */
export interface GateResult {
  sourceId: string;
  /** false = the principal may not read this source at all ("inaccessible"). */
  accessible: boolean;
  drafts: TriageIssueDraft[];
}

const gateIdOf = (draft: TriageIssueDraft): string =>
  draft.gateResourceId ?? draft.systemId;

/**
 * THE per-principal gate for every issue source (handler-enforced authz, see
 * `.claude/rules/rlac.md`; the contract's `accessNote` states exactly this):
 *
 * - A service principal: every draft is visible.
 * - The source's global rule: every draft whose object (`gateResourceId` or
 *   `systemId`) is not private to a team the principal is not in. The source
 *   always counts as accessible.
 * - A user / application without it: only drafts whose gate id (`gateResourceId`
 *   or `systemId`) its team grants allow on the source's resource type. The
 *   source counts as accessible iff at least one draft survives, it reported
 *   nothing at all (nothing to hide), or the principal holds a team grant on
 *   any object of the type (`hasAnyAccess`: their own objects are clear).
 * - Anyone else (the guest without the source's rule, a service without the
 *   wildcard, an access token that was not granted the source's rule): nothing, and the source is inaccessible. The guest never gets a
 *   team lookup.
 *
 * Team lookups are batched: ONE `accessibleSystemIds` call per resource type
 * per request, however many sources share the type.
 */
export async function gateSources({
  principal,
  inputs,
  resolver,
}: {
  principal: AuthUser;
  inputs: readonly GateInput[];
  resolver: SystemAccessResolver;
}): Promise<GateResult[]> {
  const granted = principalGrantedRuleIds(principal);
  // A guest holds no team grants: only the Anonymous role's global rules count.
  const isTeamCapable =
    (principal.type === "user" || principal.type === "application") &&
    !isGuestPrincipal(principal);

  // Which sources need a team lookup, grouped by resource type.
  const typeOf = (input: GateInput): string =>
    input.resourceType ??
    qualifyResourceType({ pluginId: input.accessRule.pluginId, resource: input.accessRule.resource });
  /** One access question: the ids of one type, asked with or without the global rule. */
  interface Lookup {
    resourceType: string;
    hasGlobalAccess: boolean;
    ids: Set<string>;
    allowed: Set<string>;
  }
  const lookups = new Map<string, Lookup>();
  const lookupOf = (args: { input: GateInput; hasGlobalAccess: boolean }) => {
    const resourceType = typeOf(args.input);
    const key = `${resourceType}:${args.hasGlobalAccess}`;
    const lookup = lookups.get(key) ?? {
      resourceType,
      hasGlobalAccess: args.hasGlobalAccess,
      ids: new Set<string>(),
      allowed: new Set<string>(),
    };
    lookups.set(key, lookup);
    return lookup;
  };
  const verdict = new Map<string, "global" | "team" | "none">();
  for (const input of inputs) {
    const isGlobal = isAccessRuleSatisfied(granted, input.accessRule);
    // An access token uses its user's team roles only for what it was granted.
    if (
      !isGlobal &&
      (!isTeamCapable ||
        !credentialCoversRule({
          user: principal,
          rule: input.accessRule.qualifiedId,
        }))
    ) {
      verdict.set(input.sourceId, "none");
      continue;
    }
    verdict.set(input.sourceId, isGlobal ? "global" : "team");
    const { ids } = lookupOf({ input, hasGlobalAccess: isGlobal });
    for (const draft of input.drafts) ids.add(gateIdOf(draft));
  }

  if (principal.type !== "service") {
    const userId = principal.id;
    const userType = principal.type;
    await Promise.all(
      [...lookups.values()].map(async (lookup) => {
        if (lookup.ids.size === 0) return;
        lookup.allowed = new Set(
          await resolver.accessibleSystemIds({
            userId,
            userType,
            resourceType: lookup.resourceType,
            systemIds: [...lookup.ids],
            action: "read",
            hasGlobalAccess: lookup.hasGlobalAccess,
          }),
        );
      }),
    );
  }

  const filtered = inputs.map((input) => {
    if (principal.type === "service") return input.drafts;
    const mode = verdict.get(input.sourceId);
    if (mode === "none") return [];
    const { allowed } = lookupOf({ input, hasGlobalAccess: mode === "global" });
    return input.drafts.filter((d) => allowed.has(gateIdOf(d)));
  });

  // A team source whose issues are all on objects the principal cannot see is
  // still READABLE when they hold a grant on any object of its type: their
  // own objects are clear. Ask once per such type (a team-only user saw
  // "not visible to you: Health checks" next to their own team's checks).
  const anyAccessByType = new Map<string, boolean>();
  const hasAnyAccess = resolver.hasAnyAccess?.bind(resolver);
  if (isTeamCapable && hasAnyAccess) {
    const types = new Set<string>();
    for (const [index, input] of inputs.entries()) {
      if (
        verdict.get(input.sourceId) === "team" &&
        input.drafts.length > 0 &&
        filtered[index].length === 0
      ) {
        types.add(typeOf(input));
      }
    }
    await Promise.all(
      [...types].map(async (resourceType) => {
        anyAccessByType.set(
          resourceType,
          await hasAnyAccess({
            userId: principal.id,
            userType: principal.type === "user" ? "user" : "application",
            resourceType,
            action: "read",
          }),
        );
      }),
    );
  }

  return inputs.map((input, index): GateResult => {
    const mode = verdict.get(input.sourceId);
    if (mode === "global") {
      return {
        sourceId: input.sourceId,
        accessible: true,
        drafts: filtered[index],
      };
    }
    if (mode === "none") {
      return { sourceId: input.sourceId, accessible: false, drafts: [] };
    }
    if (input.drafts.length === 0) {
      // Globally clear: nothing to report and nothing to hide.
      return { sourceId: input.sourceId, accessible: true, drafts: [] };
    }
    const drafts = filtered[index];
    return {
      sourceId: input.sourceId,
      accessible:
        drafts.length > 0 || anyAccessByType.get(typeOf(input)) === true,
      drafts,
    };
  });
}

/**
 * Narrow `ids` (instances of the rule's resource type, or of `resourceType`)
 * to those a principal may access with `accessRule`: everything for a service,
 * everything not private to another team for a global-rule holder, the
 * team-granted subset for any other user or application, nothing for anyone
 * else. For task sources, which get the
 * principal and enforce their own access.
 *
 * `accessible` is false only when the principal cannot hold the rule at all
 * (no global rule and not team-capable), or holds no grant on any of a
 * non-empty `ids`.
 */
export async function filterAccessibleIds({
  principal,
  accessRule,
  resourceType,
  ids,
  resolver,
}: {
  principal: AuthUser;
  accessRule: AccessRule;
  resourceType?: string;
  ids: readonly string[];
  resolver: SystemAccessResolver;
}): Promise<{ accessible: boolean; ids: string[] }> {
  if (principal.type === "service") return { accessible: true, ids: [...ids] };
  const hasGlobalAccess = isAccessRuleSatisfied(
    principalGrantedRuleIds(principal),
    accessRule,
  );
  if (
    !hasGlobalAccess &&
    (isGuestPrincipal(principal) ||
      !credentialCoversRule({ user: principal, rule: accessRule.qualifiedId }))
  ) {
    return { accessible: false, ids: [] };
  }
  if (ids.length === 0) return { accessible: true, ids: [] };
  const allowed = await resolver.accessibleSystemIds({
    userId: principal.id,
    userType: principal.type,
    resourceType:
      resourceType ??
      qualifyResourceType({ pluginId: accessRule.pluginId, resource: accessRule.resource }),
    systemIds: [...new Set(ids)],
    action: teamActionForLevel({ level: accessRule.level }),
    hasGlobalAccess,
  });
  const allowedSet = new Set(allowed);
  const kept = ids.filter((id) => allowedSet.has(id));
  return { accessible: hasGlobalAccess || kept.length > 0, ids: kept };
}
