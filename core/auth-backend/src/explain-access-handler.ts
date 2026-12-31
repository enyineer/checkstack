import { type ResourceResolverRegistry } from "@checkstack/backend-api/host";
import { ORPCError } from "@orpc/server";
import { eq, inArray } from "drizzle-orm";
import {
  isRuleGranted,
  resolveProcedureGate,
  type AccessLevel,
  type CapabilityDefinition,
  type ObjectTuple,
  type ProcedureWithMeta,
  unknownName,
} from "@checkstack/common";
import { GUEST_ACCESS_PRESETS } from "@checkstack/auth-common";
import { notFound, resourceNamesOf } from "@checkstack/backend-api";
import type {
  AuthUser,
  SafeDatabase,
} from "@checkstack/backend-api";
import type {
  ExplainAccessInput,
  ExplainAccessOutput,
  ExplainPrincipal,
} from "@checkstack/auth-common";
import * as schema from "./schema";
import type { RelationTupleStore } from "./relation-tuple-store";
import { loadEffectiveRoleRules } from "./role-rules";
import {
  canExplainPrincipal,
  explainCapability,
  explainObjectAccess,
  explainProcedure,
  type RuleContext,
  type ExplainedPrincipal,
  type ExplainLoaders,
  type ExplainObject,
  type ExplainProcedureFacts,
} from "./explain-access";
import { ANONYMOUS_ROLE_ID } from "./role-ids";

/** Titles of the guest goals (presets) that include a capability. */
function guestPresetTitlesFor({
  capabilityId,
}: {
  capabilityId: string;
}): string[] {
  return GUEST_ACCESS_PRESETS.filter((p) =>
    p.capabilityIds.includes(capabilityId),
  ).map((p) => p.title);
}

type Db = SafeDatabase<typeof schema>;

/** Which of `ids` (of `objectType`) the CALLER may read; names only for those. */
export type CallerReadableIds = (args: {
  objectType: string;
  ids: string[];
}) => Promise<ReadonlySet<string>>;

/**
 * How an explanation may refer to an object and its attached systems. It
 * names only what the CALLER can read: explaining another principal's access
 * must never reveal the names of objects (or the ids of attached systems) the
 * caller could not look up themselves. An unreadable object reads "Unknown
 * object"; an unreadable attached system becomes an anonymous
 * "hidden system N" with no id.
 */
export function objectNamesForCaller({
  objectId,
  parentIds,
  readable,
  objectNames,
  parentNames,
}: {
  objectId: string;
  parentIds: string[];
  /** Readable object ids and readable parent ids (two sets). */
  readable: { object: ReadonlySet<string>; parents: ReadonlySet<string> };
  objectNames: ReadonlyMap<string, string>;
  parentNames: ReadonlyMap<string, string>;
}): { objectName: string; parents: Array<{ id: string; name: string }> } {
  const objectName = readable.object.has(objectId)
    ? (objectNames.get(objectId) ?? unknownName({ thing: "object" }))
    : unknownName({ thing: "object" });
  let hidden = 0;
  const parents = parentIds.map((id) => {
    if (readable.parents.has(id)) {
      return { id, name: parentNames.get(id) ?? unknownName({ thing: "system" }) };
    }
    hidden += 1;
    return { id: "", name: `hidden system ${hidden}` };
  });
  return { objectName, parents };
}

/**
 * The caller's read verdict over ids, from the same decision the RPC
 * middleware makes (global read rule OR a team grant, private objects team
 * only). A service caller reads everything.
 */
export function createCallerReadableIds({
  tupleStore,
  caller,
  callerTeamIds,
}: {
  tupleStore: Pick<RelationTupleStore, "listAccessibleObjectIds">;
  caller: AuthUser | undefined;
  callerTeamIds: string[];
}): CallerReadableIds {
  return async ({ objectType, ids }) => {
    if (ids.length === 0) return new Set();
    if (caller?.type === "service") return new Set(ids);
    if (!caller) return new Set();
    const hasGlobalAccess = isRuleGranted({
      granted: caller.accessRules ?? [],
      rule: `${objectType}.read`,
    });
    return new Set(
      await tupleStore.listAccessibleObjectIds({
        objectType,
        candidateIds: ids,
        userTeamIds: callerTeamIds,
        action: "read",
        hasGlobalAccess,
      }),
    );
  };
}

/** Where the procedure metadata of every plugin contract comes from. */
export type ProcedureResolver = (args: {
  pluginId: string;
  procedure: string;
}) => ProcedureWithMeta | undefined;

function getByPath({ input, path }: { input: unknown; path: string }): unknown {
  let current: unknown = input;
  for (const key of path.split(".")) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function stringsAt({ input, path }: { input: unknown; path: string }): string[] {
  const value = getByPath({ input, path });
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === "string");
  }
  return [];
}

/**
 * Builds the `auth.explainAccess` handler: resolves the principal to its roles
 * and teams, then hands the facts to the pure tracing in `explain-access.ts`.
 * Every verdict inside is computed by the same `evaluateAccess` the middleware
 * uses (see `RelationTupleStore.decisionFacts`).
 */
export function createExplainAccess({
  db,
  tupleStore,
  getCapabilities,
  getAccessRuleTitle,
  resourceResolverRegistry,
  resolveProcedure,
  getResourceKindLabel,
}: {
  db: Db;
  tupleStore: RelationTupleStore;
  getCapabilities: () => readonly CapabilityDefinition[];
  getAccessRuleTitle: (ruleId: string) => string | undefined;
  resourceResolverRegistry?: Pick<ResourceResolverRegistry, "get">;
  resolveProcedure?: ProcedureResolver;
  getResourceKindLabel?: (resourceType: string) => string | undefined;
}) {
  const rolesWithRules = async ({
    roleIds,
  }: {
    roleIds: string[];
  }): Promise<ExplainedPrincipal["roles"]> => {
    if (roleIds.length === 0) return [];
    const [rows, rules] = await Promise.all([
      db
        .select({ id: schema.role.id, name: schema.role.name })
        .from(schema.role)
        .where(inArray(schema.role.id, roleIds)),
      loadEffectiveRoleRules({
        runner: db,
        roleIds,
        registry: getCapabilities(),
      }),
    ]);
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      rules: rules.get(r.id) ?? [],
    }));
  };

  const teamsByIds = async ({ ids }: { ids: string[] }) => {
    if (ids.length === 0) return [];
    return db
      .select({ id: schema.team.id, name: schema.team.name })
      .from(schema.team)
      .where(inArray(schema.team.id, ids));
  };

  const resolvePrincipal = async ({
    principal,
  }: {
    principal: ExplainPrincipal;
  }): Promise<ExplainedPrincipal> => {
    switch (principal.type) {
      case "guest": {
        return {
          type: "guest",
          label: "Visitors",
          roles: await rolesWithRules({ roleIds: [ANONYMOUS_ROLE_ID] }),
          teams: [],
        };
      }
      case "role": {
        if (!principal.id) throw notFound({ what: "Role id" });
        const roles = await rolesWithRules({ roleIds: [principal.id] });
        if (roles.length === 0) throw notFound({ what: "Role" });
        return {
          type: "role",
          label: `Role ${roles[0]!.name}`,
          roles,
          teams: [],
        };
      }
      case "team": {
        if (!principal.id) throw notFound({ what: "Team id" });
        const [team] = await teamsByIds({ ids: [principal.id] });
        if (!team) throw notFound({ what: "Team" });
        return {
          type: "team",
          label: `Team ${team.name}`,
          roles: [],
          teams: [team],
        };
      }
      case "user": {
        if (!principal.id) throw notFound({ what: "User id" });
        const [user] = await db
          .select({ id: schema.user.id, name: schema.user.name })
          .from(schema.user)
          .where(eq(schema.user.id, principal.id))
          .limit(1);
        if (!user) throw notFound({ what: "User" });
        const [roleRows, teamRows] = await Promise.all([
          db
            .select({ roleId: schema.userRole.roleId })
            .from(schema.userRole)
            .where(eq(schema.userRole.userId, user.id)),
          db
            .select({ teamId: schema.userTeam.teamId })
            .from(schema.userTeam)
            .where(eq(schema.userTeam.userId, user.id)),
        ]);
        return {
          type: "user",
          label: user.name,
          roles: await rolesWithRules({ roleIds: roleRows.map((r) => r.roleId) }),
          teams: await teamsByIds({ ids: teamRows.map((t) => t.teamId) }),
        };
      }
      case "application": {
        if (!principal.id) throw notFound({ what: "Application id" });
        const [app] = await db
          .select({ id: schema.application.id, name: schema.application.name })
          .from(schema.application)
          .where(eq(schema.application.id, principal.id))
          .limit(1);
        if (!app) throw notFound({ what: "Application" });
        const [roleRows, teamRows] = await Promise.all([
          db
            .select({ roleId: schema.applicationRole.roleId })
            .from(schema.applicationRole)
            .where(eq(schema.applicationRole.applicationId, app.id)),
          db
            .select({ teamId: schema.applicationTeam.teamId })
            .from(schema.applicationTeam)
            .where(eq(schema.applicationTeam.applicationId, app.id)),
        ]);
        return {
          type: "application",
          label: `Application ${app.name}`,
          roles: await rolesWithRules({ roleIds: roleRows.map((r) => r.roleId) }),
          teams: await teamsByIds({ ids: teamRows.map((t) => t.teamId) }),
        };
      }
    }
  };

  const nameOf = async ({
    objectType,
    ids,
  }: {
    objectType: string;
    ids: string[];
  }): Promise<Map<string, string>> => {
    const resolver = resourceResolverRegistry?.get(objectType);
    if (!resolver || ids.length === 0) return new Map();
    try {
      return await resourceNamesOf({ resolver, ids });
    } catch {
      return new Map();
    }
  };

  /** The caller's own teams (from the principal, else the membership tables). */
  const callerTeamIdsOf = async ({
    caller,
  }: {
    caller: AuthUser | undefined;
  }): Promise<string[]> => {
    if (!caller || caller.type === "service") return [];
    if (caller.teamIds) return caller.teamIds;
    const rows =
      caller.type === "user"
        ? await db
            .select({ teamId: schema.userTeam.teamId })
            .from(schema.userTeam)
            .where(eq(schema.userTeam.userId, caller.id))
        : await db
            .select({ teamId: schema.applicationTeam.teamId })
            .from(schema.applicationTeam)
            .where(eq(schema.applicationTeam.applicationId, caller.id));
    return rows.map((r) => r.teamId);
  };

  /** The capability (and guest goals) that include a rule, for advice wording. */
  const ruleContextFor = ({ ruleId }: { ruleId: string }): RuleContext => {
    const capability = getCapabilities().find((c) =>
      c.ruleIds.includes(ruleId),
    );
    return {
      title: getAccessRuleTitle(ruleId),
      capability: capability && {
        id: capability.id,
        title: capability.title,
        level: capability.level,
        publicSafe: capability.publicSafe === true,
      },
      guestPresets: capability
        ? guestPresetTitlesFor({ capabilityId: capability.id })
        : [],
    };
  };

  const makeLoaders = ({
    principal,
    callerReadableIds,
  }: {
    principal: ExplainedPrincipal;
    callerReadableIds: CallerReadableIds;
  }): ExplainLoaders => {
    const teamIds = principal.teams.map((t) => t.id);
    return {
      ruleTitle: ({ ruleId }) => getAccessRuleTitle(ruleId),
      ruleContext: ruleContextFor,
      hasAnyTypeGrant: async ({ objectType, action, includeCreator }) => {
        if (teamIds.length === 0) return false;
        return tupleStore.hasAnyTypeGrant({
          objectType,
          userTeamIds: teamIds,
          action,
          includeCreator,
        });
      },
      hasCreateGrant: async ({ objectType }) => {
        const creators = await tupleStore.creatorTeamIds({
          objectType,
          userTeamIds: teamIds,
        });
        return creators.length > 0;
      },
      loadObject: async ({ objectType, objectId }) => {
        const facts = await tupleStore.decisionFacts({
          objectType,
          objectId,
          userTeamIds: teamIds,
        });
        const parentIds =
          facts.inherited?.parents.flatMap((p) => (p.id ? [p.id] : [])) ?? [];
        const [readableObject, readableParents] = await Promise.all([
          callerReadableIds({ objectType, ids: [objectId] }),
          facts.parentType
            ? callerReadableIds({ objectType: facts.parentType, ids: parentIds })
            : Promise.resolve(new Set<string>()),
        ]);
        const [objectNames, parentNames] = await Promise.all([
          nameOf({ objectType, ids: [...readableObject] }),
          facts.parentType
            ? nameOf({ objectType: facts.parentType, ids: [...readableParents] })
            : Promise.resolve(new Map<string, string>()),
        ]);
        const named = objectNamesForCaller({
          objectId,
          parentIds,
          readable: { object: readableObject, parents: readableParents },
          objectNames,
          parentNames,
        });
        const namedParents = new Map(parentIds.map((id, i) => [id, named.parents[i]!]));
        const kind = getResourceKindLabel?.(objectType) ?? objectType;
        const label = `${kind.toLowerCase()} "${named.objectName}"`;
        const tupleTeamIds = new Set<string>();
        const collect = (tuples: readonly ObjectTuple[]) => {
          for (const t of tuples) {
            if (t.subjectType === "team") tupleTeamIds.add(t.subjectId);
          }
        };
        collect(facts.tuples);
        for (const p of facts.inherited?.parents ?? []) collect(p.tuples);
        const teamNames = new Map(principal.teams.map((t) => [t.id, t.name]));
        const extra = [...tupleTeamIds].filter((id) => !teamNames.has(id));
        for (const t of await teamsByIds({ ids: extra })) {
          teamNames.set(t.id, t.name);
        }
        const object: ExplainObject = {
          objectType,
          objectId,
          label,
          tuples: facts.tuples,
          inherited: facts.inherited
            ? {
                kind: facts.inherited.kind,
                parents: facts.inherited.parents.map((p) => {
                  const shown = p.id ? namedParents.get(p.id) : undefined;
                  return {
                    id: shown?.id ?? "",
                    name: shown?.name ?? "system",
                    tuples: [...p.tuples],
                  };
                }),
              }
            : undefined,
        };
        return { object, teamNames };
      },
    };
  };

  const procedureFacts = ({
    name,
    input,
  }: {
    name: string;
    input: Record<string, unknown> | undefined;
  }): ExplainProcedureFacts => {
    const dot = name.indexOf(".");
    const pluginId = dot === -1 ? "" : name.slice(0, dot);
    const procedureName = dot === -1 ? name : name.slice(dot + 1);
    const procedure = resolveProcedure?.({
      pluginId,
      procedure: procedureName,
    });
    if (!procedure) {
      throw notFound({
        what: "Procedure",
        message: `Unknown procedure "${name}". Use <plugin>.<procedure>, for example incident.resolveIncident.`,
      });
    }
    const meta = procedure["~orpc"].meta as {
      access?: Array<{ pluginId: string; resource: string; level: AccessLevel; id: string; qualifiedId: string }>;
      userType?: string;
      instanceAccess?: { by: string; parent?: { idParam: string } };
    };
    const rules = meta.access ?? [];
    const ruleIds = rules.map((r) => r.qualifiedId);
    const base: ExplainProcedureFacts = {
      name,
      userType: meta.userType ?? "authenticated",
      ruleIds,
    };
    const gate = resolveProcedureGate({ procedure, input });
    if (gate.kind === "noRule") return base;
    const createParentPath =
      meta.instanceAccess?.by === "create"
        ? meta.instanceAccess.parent?.idParam
        : undefined;
    return {
      ...base,
      gate: {
        kind: gate.kind,
        objectType: gate.objectType,
        action: gate.action,
        resourceId: gate.resourceId,
        parent: gate.parent
          ? {
              ruleId: gate.parent.accessRule.qualifiedId,
              action: gate.parent.action,
              resourceId: gate.parent.resourceId,
            }
          : undefined,
        parentType: gate.parentType,
        parentAction: gate.parentAction,
        alsoAcceptCreatorOf: gate.alsoAcceptCreatorOf,
        parentIds:
          createParentPath && input
            ? stringsAt({ input, path: createParentPath })
            : undefined,
      },
    };
  };

  return async ({
    input,
    caller,
  }: {
    input: ExplainAccessInput;
    caller: AuthUser | undefined;
  }): Promise<ExplainAccessOutput> => {
    const isService = caller?.type === "service";
    const callerId =
      caller && (caller.type === "user" || caller.type === "application")
        ? caller.id
        : undefined;
    const callerRules =
      caller && "accessRules" in caller ? (caller.accessRules ?? []) : [];
    if (
      !canExplainPrincipal({
        callerId,
        callerRules,
        principal: input.principal,
        isService,
      })
    ) {
      throw new ORPCError("FORBIDDEN", {
        message:
          "You may explain your own access. Explaining someone else needs permission to read roles and users or teams.",
      });
    }
    const principal = await resolvePrincipal({ principal: input.principal });
    const target = input.target;

    if ("capabilityId" in target) {
      const capability = getCapabilities().find((c) => c.id === target.capabilityId);
      if (!capability) {
        throw notFound({
          what: "Capability",
          message: `Unknown capability "${target.capabilityId}". List them with auth.getCapabilities.`,
        });
      }
      return explainCapability({
        principal,
        capability,
        guestPresets: guestPresetTitlesFor({ capabilityId: capability.id }),
      });
    }

    const loaders = makeLoaders({
      principal,
      callerReadableIds: createCallerReadableIds({
        tupleStore,
        caller,
        callerTeamIds: await callerTeamIdsOf({ caller }),
      }),
    });
    if ("procedure" in target) {
      const facts = procedureFacts({
        name: target.procedure,
        input: target.input,
      });
      return explainProcedure({ principal, procedure: facts, loaders });
    }

    // objectType / objectId / action
    const dot = target.objectType.indexOf(".");
    if (dot === -1) {
      throw new ORPCError("BAD_REQUEST", {
        message: `objectType must be qualified as <plugin>.<resource>, for example catalog.system. List them with auth.getResourceKinds.`,
      });
    }
    const ruleLevel: AccessLevel =
      target.action === "share" ? "manage" : target.action;
    const ruleId = `${target.objectType}.${ruleLevel}`;
    const { object, teamNames } = await loaders.loadObject({
      objectType: target.objectType,
      objectId: target.objectId,
    });
    return explainObjectAccess({
      principal,
      object,
      action: target.action,
      ruleId,
      ruleTitle: getAccessRuleTitle(ruleId),
      ruleContext: ruleContextFor({ ruleId }),
      teamNames,
    });
  };
}
