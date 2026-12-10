import { mock } from "bun:test";
import type { RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import {
  evaluateAccess,
  isPrivateObject,
  type InheritedAccess,
  type InheritanceKind,
  type ObjectAccessAction,
  type ObjectTuple,
} from "@checkstack/common";

/**
 * An in-memory world for testing team-access inheritance END TO END through a
 * plugin's real router and the platform `autoAuthMiddleware`.
 *
 * The auth service it hands out is a fake whose verdicts come from the SAME
 * pure `evaluateAccess` the auth backend runs, over relation tuples, team
 * memberships and the child -> parent links of ONE child type. So a test pins
 * the contract a plugin's procedures declare (rule levels, `instanceAccess`
 * modes) against the shared decision engine with no database.
 *
 * Reference use: `core/incident-backend/src/team-inheritance.test.ts` (the
 * pattern) and the `team-inheritance.test.ts` of each configuration plugin.
 */

const PARENT_TYPE = "catalog.system";

/** The private marker tuple of an object (closes the global path). */
export const PRIVATE_MARKER: ObjectTuple = {
  relation: "private",
  subjectType: "public",
  subjectId: "*",
};

/** A team's role tuple. */
export function teamRole({
  teamId,
  role,
}: {
  teamId: string;
  role: "viewer" | "responder" | "editor" | "owner";
}): ObjectTuple {
  return { relation: role, subjectType: "team", subjectId: teamId };
}

const ROLE_LEVEL: Record<"read" | "operate" | "manage", string[]> = {
  read: ["viewer", "responder", "editor", "owner"],
  operate: ["responder", "editor", "owner"],
  manage: ["editor", "owner"],
};

export interface InheritanceWorld {
  /** The child type under test, e.g. `dashboards.dashboard`. */
  childType: string;
  kind: InheritanceKind;
  /** Place a team role (or privacy marker) on a system. */
  setSystemTuples(args: { systemId: string; tuples: ObjectTuple[] }): void;
  /** Place direct tuples on a child. */
  setChildTuples(args: { childId: string; tuples: ObjectTuple[] }): void;
  /** Put a user on teams. */
  setTeams(args: { userId: string; teamIds: string[] }): void;
  /** The systems a child is linked to (what the plugin's `parentsOf` returns). */
  setLinks(args: { childId: string; systemIds: string[] }): void;
  links: Map<string, string[]>;
  /** The fake auth service. */
  auth: RpcContext["auth"];
  /** An RPC context for a caller holding only the given global rules. */
  caller(args: {
    userId: string;
    rules?: string[];
    pluginId: string;
  }): RpcContext;
}

/** Build a world for ONE inheriting child type. */
export function createInheritanceWorld({
  childType,
  kind,
}: {
  childType: string;
  kind: InheritanceKind;
}): InheritanceWorld {
  const tuples = new Map<string, ObjectTuple[]>();
  const links = new Map<string, string[]>();
  const teams = new Map<string, string[]>();

  function inheritedOf({
    type,
    id,
  }: {
    type: string;
    id: string;
  }): InheritedAccess | undefined {
    const parents = type === childType ? (links.get(id) ?? []) : [];
    return parents.length > 0
      ? {
          kind,
          parents: parents.map((p) => ({
            id: p,
            tuples: tuples.get(`${PARENT_TYPE}:${p}`) ?? [],
          })),
        }
      : undefined;
  }

  function decide({
    userId,
    type,
    id,
    action,
    hasGlobalAccess,
  }: {
    userId: string;
    type: string;
    id: string;
    action: ObjectAccessAction;
    hasGlobalAccess: boolean;
  }): boolean {
    return evaluateAccess({
      tuples: tuples.get(`${type}:${id}`) ?? [],
      userTeamIds: teams.get(userId) ?? [],
      action,
      hasGlobalAccess,
      inherited: inheritedOf({ type, id }),
    });
  }

  const base = createMockRpcContext().auth;
  const auth = {
    ...base,
    getAnonymousAccessRules: () => Promise.resolve([] as string[]),
    // Ids that are NOT private (own marker, or every linked system private).
    filterPublicObjectIds: ({
      objectType,
      objectIds,
    }: {
      objectType: string;
      objectIds: string[];
    }) =>
      Promise.resolve(
        objectIds.filter(
          (id) =>
            !isPrivateObject({
              tuples: tuples.get(`${objectType}:${id}`) ?? [],
              inherited: inheritedOf({ type: objectType, id }),
            }),
        ),
      ),
    check: ({
      userId,
      objectType,
      objectId,
      action,
      hasGlobalAccess,
    }: {
      userId: string;
      objectType: string;
      objectId: string;
      action: ObjectAccessAction;
      hasGlobalAccess: boolean;
    }) =>
      Promise.resolve({
        hasAccess: decide({
          userId,
          type: objectType,
          id: objectId,
          action,
          hasGlobalAccess,
        }),
      }),
    listAccessibleObjectIds: ({
      userId,
      objectType,
      objectIds,
      action,
      hasGlobalAccess,
    }: {
      userId: string;
      objectType: string;
      objectIds: string[];
      action: ObjectAccessAction;
      hasGlobalAccess: boolean;
    }) =>
      Promise.resolve(
        objectIds.filter((id) =>
          decide({
            userId,
            type: objectType,
            id,
            action,
            hasGlobalAccess,
          }),
        ),
      ),
    // The read scope over every object the world knows of this type: the
    // exact per-object `decide` verdict, folded into an `all`/`ids` scope.
    resolveReadScope: ({
      userId,
      objectType,
      action,
      hasGlobalAccess,
    }: {
      userId?: string;
      objectType: string;
      action: ObjectAccessAction;
      hasGlobalAccess: boolean;
    }) => {
      const known = new Set<string>();
      for (const key of tuples.keys()) {
        const [type, id] = key.split(":");
        if (type === objectType && id) known.add(id);
      }
      if (objectType === childType) {
        for (const id of links.keys()) known.add(id);
      }
      const verdicts = [...known].map((id) => ({
        id,
        ok: decide({
          userId: userId ?? "",
          type: objectType,
          id,
          action,
          hasGlobalAccess,
        }),
      }));
      return Promise.resolve(
        hasGlobalAccess
          ? {
              kind: "all" as const,
              except: verdicts.filter((v) => !v.ok).map((v) => v.id),
            }
          : {
              kind: "ids" as const,
              ids: verdicts.filter((v) => v.ok).map((v) => v.id),
            },
      );
    },
    // Any team role satisfying the action on the type's objects, or (for the
    // inheriting child type) on any system.
    hasAnyTypeGrant: ({
      userId,
      objectType,
      action,
    }: {
      userId: string;
      objectType: string;
      action: "read" | "operate" | "manage";
    }) => {
      const mine = new Set(teams.get(userId));
      const types =
        objectType === childType ? [childType, PARENT_TYPE] : [objectType];
      let hasGrant = false;
      for (const [key, list] of tuples) {
        if (!types.includes(key.split(":")[0]!)) continue;
        if (
          list.some(
            (t) =>
              t.subjectType === "team" &&
              mine.has(t.subjectId) &&
              ROLE_LEVEL[action].includes(t.relation),
          )
        ) {
          hasGrant = true;
        }
      }
      return Promise.resolve({ hasGrant });
    },
    // Mirrors `authorizeCreate` for an inheriting child type: a parent-gated
    // create needs no owning team.
    authorizeCreate: ({
      requestedTeamId,
      hasGlobalManage,
      alreadyAuthorized,
    }: {
      requestedTeamId?: string;
      hasGlobalManage: boolean;
      alreadyAuthorized: boolean;
    }) => {
      if (hasGlobalManage || alreadyAuthorized) {
        return Promise.resolve({
          ownerTeamId: requestedTeamId ?? null,
          isPrivate: false,
        });
      }
      return Promise.reject(new Error("FORBIDDEN"));
    },
    setOwner: mock(() => Promise.resolve()),
  } as unknown as RpcContext["auth"];

  return {
    childType,
    kind,
    links,
    auth,
    setSystemTuples: ({ systemId, tuples: list }) => {
      tuples.set(`${PARENT_TYPE}:${systemId}`, list);
    },
    setChildTuples: ({ childId, tuples: list }) => {
      tuples.set(`${childType}:${childId}`, list);
    },
    setTeams: ({ userId, teamIds }) => {
      teams.set(userId, teamIds);
    },
    setLinks: ({ childId, systemIds }) => {
      links.set(childId, systemIds);
    },
    caller: ({ userId, rules = [], pluginId }) => {
      const context = createMockRpcContext({
        pluginMetadata: { pluginId },
        user: { type: "user", id: userId, accessRules: rules },
      });
      return { ...context, auth };
    },
  };
}
