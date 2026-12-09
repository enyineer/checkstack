import { ORPCError } from "@orpc/server";
import { eq, inArray } from "drizzle-orm";
import {
  qualifyAccessRuleId,
  resolveProcedureGate,
  type AccessLevel,
  type CapabilityDefinition,
  type ObjectTuple,
  type ProcedureWithMeta,
} from "@checkstack/common";
import { GUEST_ACCESS_PRESETS } from "@checkstack/auth-common";
import type {
  AuthUser,
  ResourceResolverRegistry,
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

/** Where the procedure metadata of every plugin contract comes from. */
export type ProcedureResolver = (args: {
  pluginId: string;
  procedure: string;
}) => ProcedureWithMeta | undefined;

function notFound(what: string) {
  return new ORPCError("NOT_FOUND", { message: `${what} not found` });
}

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
          label: "Guests",
          roles: await rolesWithRules({ roleIds: [ANONYMOUS_ROLE_ID] }),
          teams: [],
        };
      }
      case "role": {
        if (!principal.id) throw notFound("Role id");
        const roles = await rolesWithRules({ roleIds: [principal.id] });
        if (roles.length === 0) throw notFound("Role");
        return {
          type: "role",
          label: `Role ${roles[0]!.name}`,
          roles,
          teams: [],
        };
      }
      case "team": {
        if (!principal.id) throw notFound("Team id");
        const [team] = await teamsByIds({ ids: [principal.id] });
        if (!team) throw notFound("Team");
        return {
          type: "team",
          label: `Team ${team.name}`,
          roles: [],
          teams: [team],
        };
      }
      case "user": {
        if (!principal.id) throw notFound("User id");
        const [user] = await db
          .select({ id: schema.user.id, name: schema.user.name })
          .from(schema.user)
          .where(eq(schema.user.id, principal.id))
          .limit(1);
        if (!user) throw notFound("User");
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
        if (!principal.id) throw notFound("Application id");
        const [app] = await db
          .select({ id: schema.application.id, name: schema.application.name })
          .from(schema.application)
          .where(eq(schema.application.id, principal.id))
          .limit(1);
        if (!app) throw notFound("Application");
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
      return await resolver.resolveNames(ids);
    } catch {
      return new Map();
    }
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
  }: {
    principal: ExplainedPrincipal;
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
      loadObject: async ({ objectType, objectId }) => {
        const facts = await tupleStore.decisionFacts({
          objectType,
          objectId,
          userTeamIds: teamIds,
        });
        const names = await nameOf({ objectType, ids: [objectId] });
        const kind = getResourceKindLabel?.(objectType) ?? objectType;
        const label = `${kind.toLowerCase()} "${names.get(objectId) ?? objectId}"`;
        const parentNames = facts.parentType
          ? await nameOf({
              objectType: facts.parentType,
              ids:
                facts.inherited?.parents.flatMap((p) => (p.id ? [p.id] : [])) ??
                [],
            })
          : new Map<string, string>();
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
                parents: facts.inherited.parents.map((p) => ({
                  id: p.id ?? "",
                  name: parentNames.get(p.id ?? "") ?? p.id ?? "system",
                  tuples: [...p.tuples],
                })),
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
      throw new ORPCError("NOT_FOUND", {
        message: `Unknown procedure "${name}". Use <plugin>.<procedure>, for example incident.resolveIncident.`,
      });
    }
    const meta = procedure["~orpc"].meta as {
      access?: Array<{ pluginId: string; resource: string; level: AccessLevel; id: string }>;
      userType?: string;
      instanceAccess?: { create?: { parent?: { idParam: string } } };
    };
    const rules = meta.access ?? [];
    const ruleIds = rules.map((r) =>
      qualifyAccessRuleId({ pluginId: r.pluginId }, r as never),
    );
    const base: ExplainProcedureFacts = {
      name,
      userType: meta.userType ?? "authenticated",
      ruleIds,
    };
    if (rules.length === 0) return base;
    const gate = resolveProcedureGate({ procedure, input });
    const createParentPath =
      meta.instanceAccess?.create?.parent?.idParam ??
      (rules[0] as { instanceAccess?: { create?: { parent?: { idParam: string } } } })
        .instanceAccess?.create?.parent?.idParam;
    return {
      ...base,
      gate: {
        kind: gate.kind,
        objectType: gate.objectType,
        action: gate.action,
        resourceId: gate.resourceId,
        parent: gate.parent
          ? {
              ruleId: qualifyAccessRuleId(
                { pluginId: gate.parent.accessRule.pluginId },
                gate.parent.accessRule,
              ),
              action: gate.parent.action,
              resourceId: gate.parent.resourceId,
            }
          : undefined,
        parentType: gate.parentType,
        parentAction: gate.parentAction,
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
        throw new ORPCError("NOT_FOUND", {
          message: `Unknown capability "${target.capabilityId}". List them with auth.getCapabilities.`,
        });
      }
      return explainCapability({
        principal,
        capability,
        guestPresets: guestPresetTitlesFor({ capabilityId: capability.id }),
      });
    }

    const loaders = makeLoaders({ principal });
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
