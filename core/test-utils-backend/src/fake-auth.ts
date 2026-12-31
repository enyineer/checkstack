import { mock } from "bun:test";
import { ORPCError } from "@orpc/server";
import type { RpcContext } from "@checkstack/backend-api";
import {
  evaluateAccess,
  isPrivateObject,
  type InheritedAccess,
  type InheritanceKind,
  type ObjectAccessAction,
  type ObjectTuple,
} from "@checkstack/common";
import { createMockRpcContext } from "./mock-rpc-context";

/** The parent type team-access inheritance runs through. */
export const INHERITANCE_PARENT_TYPE = "catalog.system";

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

export interface FakeAuthOptions {
  /**
   * Make one child type inherit team access from systems (`catalog.system`)
   * through links set with `setLinks`. Omit for a world without inheritance.
   */
  inheritance?: { childType: string; kind: InheritanceKind };
  /** Rules the anonymous role holds (`getAnonymousAccessRules`). */
  anonymousRules?: string[];
}

/**
 * An in-memory relation store behind a fake `AuthService`.
 *
 * The verdicts come from the SAME pure `evaluateAccess` the auth backend runs,
 * over relation tuples, team memberships and (optionally) the child -> parent
 * links of ONE inheriting type. So a test pins what a procedure's
 * `instanceAccess` mode declares against the shared decision engine, with no
 * database.
 */
export interface FakeAuth {
  /** The fake auth service to put on an `RpcContext`. */
  auth: RpcContext["auth"];
  /** Replace the tuples of `<objectType>:<objectId>`. */
  setTuples(args: {
    objectType: string;
    objectId: string;
    tuples: ObjectTuple[];
  }): void;
  /** Put a user on teams. */
  setTeams(args: { userId: string; teamIds: string[] }): void;
  /** Let a user create a type (a type-level `creator` grant). */
  setCreator(args: { userId: string; objectType: string }): void;
  /** The systems a child of the inheriting type is linked to. */
  setLinks(args: { childId: string; systemIds: string[] }): void;
  /** The child -> systems links (what a plugin's `parentsOf` returns). */
  links: Map<string, string[]>;
}

/** Build a fake relation-backed auth service. */
export function createFakeAuth({
  inheritance,
  anonymousRules = [],
}: FakeAuthOptions = {}): FakeAuth {
  const tuples = new Map<string, ObjectTuple[]>();
  const links = new Map<string, string[]>();
  const teams = new Map<string, string[]>();
  const creators = new Map<string, Set<string>>();
  const childType = inheritance?.childType;

  function inheritedOf({
    type,
    id,
  }: {
    type: string;
    id: string;
  }): InheritedAccess | undefined {
    if (!inheritance || type !== inheritance.childType) return undefined;
    const parents = links.get(id) ?? [];
    return parents.length > 0
      ? {
          kind: inheritance.kind,
          parents: parents.map((p) => ({
            id: p,
            tuples: tuples.get(`${INHERITANCE_PARENT_TYPE}:${p}`) ?? [],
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
    getAnonymousAccessRules: () => Promise.resolve([...anonymousRules]),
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
    // The read scope over every object the store knows of this type: the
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
      includeCreator = false,
    }: {
      userId: string;
      objectType: string;
      action: "read" | "operate" | "manage";
      includeCreator?: boolean;
    }) => {
      const mine = new Set(teams.get(userId));
      const types =
        objectType === childType
          ? [childType, INHERITANCE_PARENT_TYPE]
          : [objectType];
      // As in the auth backend: a `creator` grant covers no existing object, so
      // it counts only when asked for (the `type` mode does).
      let hasGrant =
        includeCreator && (creators.get(userId)?.has(objectType) ?? false);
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
    hasCreateCapability: ({
      userId,
      objectType,
    }: {
      userId: string;
      objectType: string;
    }) =>
      Promise.resolve({
        hasCapability: creators.get(userId)?.has(objectType) ?? false,
      }),
    // Mirrors `authorizeCreate`: global manage, a parent gate that already
    // authorized the call, or a type-level `creator` grant.
    authorizeCreate: ({
      userId,
      objectType,
      requestedTeamId,
      hasGlobalManage,
      alreadyAuthorized,
    }: {
      userId: string;
      objectType: string;
      requestedTeamId?: string;
      hasGlobalManage: boolean;
      alreadyAuthorized?: boolean;
    }) => {
      if (
        hasGlobalManage ||
        alreadyAuthorized ||
        creators.get(userId)?.has(objectType)
      ) {
        return Promise.resolve({
          ownerTeamId: requestedTeamId ?? null,
          isPrivate: false,
        });
      }
      return Promise.reject(
        new ORPCError("FORBIDDEN", {
          message: "You may not create this resource",
        }),
      );
    },
    setOwner: mock(() => Promise.resolve()),
  } as unknown as RpcContext["auth"];

  return {
    auth,
    links,
    setTuples: ({ objectType, objectId, tuples: list }) => {
      tuples.set(`${objectType}:${objectId}`, list);
    },
    setTeams: ({ userId, teamIds }) => {
      teams.set(userId, teamIds);
    },
    setCreator: ({ userId, objectType }) => {
      const set = creators.get(userId) ?? new Set<string>();
      set.add(objectType);
      creators.set(userId, set);
    },
    setLinks: ({ childId, systemIds }) => {
      links.set(childId, systemIds);
    },
  };
}
