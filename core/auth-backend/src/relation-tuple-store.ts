import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import type {
  ResourceInheritanceEdge,
  SafeDatabase,
} from "@checkstack/backend-api";
import {
  PRIVATE_RELATION,
  PUBLIC_SUBJECT_ID,
  PUBLIC_SUBJECT_TYPE,
  TEAM_ROLES,
  evaluateAccess,
  inheritedRoleSatisfies,
  isPrivateObject,
  teamRolesSatisfying,
  teamRoleSatisfies,
  type InheritedAccess,
  type ObjectAccessAction,
  type ObjectTuple,
  type ReadScope,
  type TeamAccessAction,
  type TeamRole,
  noLongerExistsText,
} from "@checkstack/common";
import * as schema from "./schema";

/**
 * The relation-tuple store (Target B): the single ReBAC engine that replaces
 * resource_team_access / resource_access_settings / resource_create_grant.
 *
 * Team roles on a concrete object, lowest to highest (see `@checkstack/common`
 * `team-access.ts`, which owns the pure decision):
 * - viewer:    READ
 * - responder: READ + OPERATE
 * - editor:    READ + OPERATE + MANAGE
 * - owner:     the single owning team; editor + may SHARE the object
 * `creator` lives only on the type-level object (objectId "*").
 *
 * INHERITANCE: a child type (incident, ...) registers an edge to its parent
 * system in the inheritance registry. Access to a child is then "a direct role
 * on the child OR the team's role on its linked system(s)" (any/all by kind),
 * and a private system makes its attached children private. Every method below
 * resolves the links with ONE set-based call per parent edge and ONE tuple
 * query per type - never per object.
 */
// A single marker tuple `(object, "private", "public:*")` records that the
// object is PRIVATE (the global RBAC path is closed for it). Its ABSENCE is the
// default (globally readable). Privacy is encoded as an explicit marker - rather
// than "absence of a public marker" - so that a private object with ZERO team
// grants is still distinguishable from a never-configured one and stays denied
// to global-rule holders (preserving the old teamOnly fail-closed invariant).
export {
  PRIVATE_RELATION,
  PUBLIC_SUBJECT_ID,
  PUBLIC_SUBJECT_TYPE,
  evaluateAccess,
  type ObjectTuple,
} from "@checkstack/common";
export const TYPE_OBJECT_ID = "*";

/** A team that stands for an object: its owner, or (as a fallback) an editor. */
export interface ObjectOwner {
  objectId: string;
  teamId: string;
  teamName: string;
  relation: "owner" | "editor";
}

/** What a write of the store changed on the objects of one type. */
export interface GrantChange {
  objectType: string;
  objectIds: string[];
  teamIds: string[];
}

/** Rows per write statement (well below Postgres' bind-parameter limit). */
const WRITE_BATCH = 500;

/**
 * PURE: the role `teamId` reaches on a child through its linked systems, as one
 * role: the highest whose action the inheritance rule satisfies. Undefined when
 * the team reaches nothing.
 */
export function inheritedTeamRole({
  inherited,
  teamId,
}: {
  inherited: InheritedAccess | undefined;
  teamId: string;
}): TeamRole | undefined {
  const teamIds = new Set([teamId]);
  const highestFirst = [
    ["owner", "share"],
    ["editor", "manage"],
    ["responder", "operate"],
    ["viewer", "read"],
  ] as const;
  return highestFirst.find(([, action]) =>
    inheritedRoleSatisfies({ inherited, teamIds, action }),
  )?.[0];
}

const relationRank = (relation: string): number => (relation === "owner" ? 0 : 1);

/**
 * PURE: one team per object from its owner/editor tuples. An owner always wins
 * (the first by name when there are several); without one, an editor team
 * stands in when `fallbackToEditors` is set, again the first by name. Objects
 * with neither are omitted.
 */
export function pickObjectTeams({
  rows,
  fallbackToEditors,
}: {
  rows: ReadonlyArray<{
    objectId: string;
    teamId: string;
    teamName: string;
    relation: string;
  }>;
  fallbackToEditors: boolean;
}): ObjectOwner[] {
  const best = new Map<string, ObjectOwner>();
  for (const row of rows) {
    if (row.relation !== "owner" && !(fallbackToEditors && row.relation === "editor")) {
      continue;
    }
    const candidate: ObjectOwner = {
      objectId: row.objectId,
      teamId: row.teamId,
      teamName: row.teamName,
      relation: row.relation === "owner" ? "owner" : "editor",
    };
    const current = best.get(row.objectId);
    if (
      !current ||
      relationRank(candidate.relation) < relationRank(current.relation) ||
      (relationRank(candidate.relation) === relationRank(current.relation) &&
        candidate.teamName.localeCompare(current.teamName) < 0)
    ) {
      best.set(row.objectId, candidate);
    }
  }
  return [...best.values()];
}

export type Relation = TeamRole | "creator";

/** Relations that grant access to a concrete object (not `creator`). */
const READ_RELATIONS = new Set<string>(TEAM_ROLES);

/**
 * The tuple relations that count as "a team grant on this type" for the
 * frontend surface gate. `manage` (default) is creator + editor + owner;
 * `operate` is responder and up; `read` adds the viewer relation. With
 * `objectGrantsOnly` the type-wide `creator` grant (which covers no existing
 * object) is dropped.
 */
export function relationsForTypeGrants({
  action,
  objectGrantsOnly,
}: {
  action: TeamAccessAction;
  objectGrantsOnly: boolean;
}): Relation[] {
  const relations: Relation[] = [...teamRolesSatisfying({ action })];
  if (action === "manage" && !objectGrantsOnly) relations.unshift("creator");
  return relations;
}

/** Where the store reads inheritance edges from (the shared registry). */
export interface InheritanceSource {
  get(childType: string): ResourceInheritanceEdge | undefined;
  childTypesOf(parentType: string): string[];
  list(): ResourceInheritanceEdge[];
}

type AuthDb = SafeDatabase<typeof schema>;
type TupleTx = Parameters<Parameters<AuthDb["transaction"]>[0]>[0];

/** A grant was written for a team that does not exist. */
export class TeamNotFoundError extends Error {
  constructor(readonly teamId: string) {
    super(noLongerExistsText({ thing: "team" }));
    this.name = "TeamNotFoundError";
  }
}

/** The primary key of a tuple: a conflict on it is the same grant again. */
const tupleKey = [
  schema.relationTuple.objectType,
  schema.relationTuple.objectId,
  schema.relationTuple.relation,
  schema.relationTuple.subjectType,
  schema.relationTuple.subjectId,
];

/**
 * One writer at a time per object, on every pod, until the transaction ends:
 * a role change deletes and inserts, so two at once would not see each other.
 */
async function lockObject({
  tx,
  objectType,
  objectId,
}: {
  tx: TupleTx;
  objectType: string;
  objectId: string;
}): Promise<void> {
  const key = `relation-tuple:${objectType}:${objectId}`;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
}

/** The team exists, and stays until the transaction ends. */
async function lockTeam({ tx, teamId }: { tx: TupleTx; teamId: string }): Promise<void> {
  const rows = await tx
    .select({ id: schema.team.id })
    .from(schema.team)
    .where(eq(schema.team.id, teamId))
    .for("share");
  if (rows.length === 0) throw new TeamNotFoundError(teamId);
}

/** There is one owning team per object: any other owner becomes an editor. */
async function demoteOtherOwners({
  tx,
  objectType,
  objectId,
  teamId,
}: {
  tx: TupleTx;
  objectType: string;
  objectId: string;
  teamId: string;
}): Promise<void> {
  const owners = await tx
    .delete(schema.relationTuple)
    .where(
      and(
        eq(schema.relationTuple.objectType, objectType),
        eq(schema.relationTuple.objectId, objectId),
        eq(schema.relationTuple.relation, "owner"),
        eq(schema.relationTuple.subjectType, "team"),
        ne(schema.relationTuple.subjectId, teamId),
      ),
    )
    .returning({ subjectId: schema.relationTuple.subjectId });
  if (owners.length === 0) return;
  await tx
    .insert(schema.relationTuple)
    .values(
      owners.map(({ subjectId }) => ({
        objectType,
        objectId,
        relation: "editor",
        subjectType: "team",
        subjectId,
      })),
    )
    .onConflictDoNothing({ target: tupleKey });
}

export class RelationTupleStore {
  constructor(
    private readonly db: AuthDb,
    /**
     * The inheritance registry (child type -> parent system). Absent in tests
     * that exercise direct grants only: no type then inherits anything.
     */
    private readonly inheritance?: InheritanceSource,
  ) {}

  private rowsForObject(objectType: string, objectId: string) {
    return this.db
      .select({
        relation: schema.relationTuple.relation,
        subjectType: schema.relationTuple.subjectType,
        subjectId: schema.relationTuple.subjectId,
      })
      .from(schema.relationTuple)
      .where(
        and(
          eq(schema.relationTuple.objectType, objectType),
          eq(schema.relationTuple.objectId, objectId),
        ),
      );
  }

  /**
   * The tuples that can influence a decision for `objectIds` of one type: the
   * privacy marker and the caller's own team roles (every other tuple is
   * irrelevant to the verdict, so it is never read). Grouped per object id.
   */
  private async decisionTuples({
    objectType,
    objectIds,
    userTeamIds,
  }: {
    objectType: string;
    objectIds: string[];
    userTeamIds: readonly string[];
  }): Promise<Map<string, ObjectTuple[]>> {
    const rows = await this.db
      .select({
        objectId: schema.relationTuple.objectId,
        relation: schema.relationTuple.relation,
        subjectType: schema.relationTuple.subjectType,
        subjectId: schema.relationTuple.subjectId,
      })
      .from(schema.relationTuple)
      .where(
        and(
          eq(schema.relationTuple.objectType, objectType),
          inArray(schema.relationTuple.objectId, objectIds),
          or(
            and(
              eq(schema.relationTuple.subjectType, PUBLIC_SUBJECT_TYPE),
              eq(schema.relationTuple.relation, PRIVATE_RELATION),
            ),
            userTeamIds.length > 0
              ? and(
                  eq(schema.relationTuple.subjectType, "team"),
                  inArray(schema.relationTuple.subjectId, [...userTeamIds]),
                  inArray(schema.relationTuple.relation, [...TEAM_ROLES]),
                )
              : undefined,
          ),
        ),
      );
    const byObject = new Map<string, ObjectTuple[]>();
    for (const r of rows) {
      const list = byObject.get(r.objectId) ?? [];
      list.push(r);
      byObject.set(r.objectId, list);
    }
    return byObject;
  }

  /**
   * The parent systems each child of `objectType` is attached to, with each
   * parent's decision tuples, for children whose type registered an inheritance
   * edge. TWO set-based reads regardless of how many children: the owning
   * plugin's `parentsOf` and one tuple query over the union of parents. Children
   * with no linked parent are absent (they inherit nothing). Throws when the
   * contributor fails: the callers fail CLOSED.
   */
  private async inheritedAccessFor({
    objectType,
    objectIds,
    userTeamIds,
  }: {
    objectType: string;
    objectIds: string[];
    userTeamIds: readonly string[];
  }): Promise<Map<string, InheritedAccess>> {
    const edge = this.inheritance?.get(objectType);
    if (!edge || objectIds.length === 0) return new Map();
    const links = await edge.parentsOf({ childIds: objectIds });
    const parentIds = [...new Set([...links.values()].flat())];
    if (parentIds.length === 0) return new Map();
    const parentTuples = await this.decisionTuples({
      objectType: edge.parentType,
      objectIds: parentIds,
      userTeamIds,
    });
    const result = new Map<string, InheritedAccess>();
    for (const [childId, ids] of links) {
      const unique = [...new Set(ids)];
      if (unique.length === 0) continue;
      result.set(childId, {
        kind: edge.kind,
        parents: unique.map((id) => ({
          id,
          tuples: parentTuples.get(id) ?? [],
        })),
      });
    }
    return result;
  }

  /**
   * Everything the access decision for ONE object reads, for `auth.explainAccess`:
   * its privacy marker plus the given teams' roles on it, and (for a type that
   * inherits) the attached systems with the same facts. The very same reads
   * `check` uses, so an explanation can never describe a different decision.
   */
  async decisionFacts({
    objectType,
    objectId,
    userTeamIds,
  }: {
    objectType: string;
    objectId: string;
    userTeamIds: readonly string[];
  }): Promise<{
    tuples: ObjectTuple[];
    inherited?: InheritedAccess;
    parentType?: string;
  }> {
    const [tuples, inherited] = await Promise.all([
      this.decisionTuples({ objectType, objectIds: [objectId], userTeamIds }),
      this.inheritedAccessFor({
        objectType,
        objectIds: [objectId],
        userTeamIds,
      }),
    ]);
    return {
      tuples: tuples.get(objectId) ?? [],
      inherited: inherited.get(objectId),
      parentType: this.inheritance?.get(objectType)?.parentType,
    };
  }

  /**
   * The ids of `candidateIds` the caller may access at `action`: direct team
   * roles, inherited roles through the linked systems, the privacy marker (own
   * or propagated) and the caller's global verdict. Order is preserved.
   */
  private async decide({
    objectType,
    candidateIds,
    userTeamIds,
    action,
    hasGlobalAccess,
  }: {
    objectType: string;
    candidateIds: string[];
    userTeamIds: string[];
    action: ObjectAccessAction;
    hasGlobalAccess: boolean;
  }): Promise<string[]> {
    if (candidateIds.length === 0) return [];
    // No global verdict and no team: nothing can grant access, so skip the reads.
    if (!hasGlobalAccess && userTeamIds.length === 0) return [];
    const [byObject, inherited] = await Promise.all([
      this.decisionTuples({ objectType, objectIds: candidateIds, userTeamIds }),
      this.inheritedAccessFor({
        objectType,
        objectIds: candidateIds,
        userTeamIds,
      }),
    ]);
    return candidateIds.filter((id) =>
      evaluateAccess({
        tuples: byObject.get(id) ?? [],
        userTeamIds,
        action,
        hasGlobalAccess,
        inherited: inherited.get(id),
      }),
    );
  }

  /** Decide access to a single object. */
  async check({
    objectType,
    objectId,
    userTeamIds,
    action,
    hasGlobalAccess,
  }: {
    objectType: string;
    objectId: string;
    userTeamIds: string[];
    action: ObjectAccessAction;
    hasGlobalAccess: boolean;
  }): Promise<boolean> {
    const allowed = await this.decide({
      objectType,
      candidateIds: [objectId],
      userTeamIds,
      action,
      hasGlobalAccess,
    });
    return allowed.length > 0;
  }

  /** Filter candidate ids of a type to those the caller can access. */
  async listAccessibleObjectIds({
    objectType,
    candidateIds,
    userTeamIds,
    action,
    hasGlobalAccess,
  }: {
    objectType: string;
    candidateIds: string[];
    userTeamIds: string[];
    action: ObjectAccessAction;
    hasGlobalAccess: boolean;
  }): Promise<string[]> {
    return this.decide({
      objectType,
      candidateIds,
      userTeamIds,
      action,
      hasGlobalAccess,
    });
  }

  /**
   * The caller's READ SCOPE over `objectType` at `action`, for list endpoints
   * that filter in their own database. Mirrors {@link decide} for every object:
   *
   * - team-granted ids = direct roles satisfying `action` plus roles reached
   *   through a parent system (a team grant never restricts, it only adds);
   * - a PRIVATE object (own marker, or every linked system private) closes the
   *   global path, so it is readable only through a team role;
   * - hence global caller: everything except the private objects with no team
   *   role; non-global caller: exactly the team-granted ids.
   *
   * Set-based: one `listObjectsForTeams` (+ inheritance reads) and, only for a
   * global caller, one `listPrivateObjectIds` (served by the caller from cache).
   */
  async resolveReadScope({
    objectType,
    userTeamIds,
    action,
    hasGlobalAccess,
    loadPrivateIds,
  }: {
    objectType: string;
    userTeamIds: string[];
    action: TeamAccessAction;
    hasGlobalAccess: boolean;
    /** Private object ids of the type (cache-first in the router). */
    loadPrivateIds: () => Promise<string[]>;
  }): Promise<ReadScope> {
    if (!hasGlobalAccess && userTeamIds.length === 0) {
      return { kind: "ids", ids: [] };
    }
    const granted =
      userTeamIds.length === 0
        ? []
        : await this.listObjectsForTeams({
            objectType,
            teamIds: userTeamIds,
            relations: [...teamRolesSatisfying({ action })],
            inheritedAction: action,
          });
    if (!hasGlobalAccess) return { kind: "ids", ids: granted };
    const grantedSet = new Set(granted);
    const privateIds = await loadPrivateIds();
    return {
      kind: "all",
      except: privateIds.filter((id) => !grantedSet.has(id)),
    };
  }

  /**
   * Every concrete object id of a type on which one of `teamIds` holds one of
   * `relations` (never the type-level `*` row). One query served by the
   * `relation_tuple_by_subject` index (`team`, teamId, objectType, relation).
   */
  async listObjectsForTeams({
    objectType,
    teamIds,
    relations,
    inheritedAction,
  }: {
    objectType: string;
    teamIds: string[];
    relations: TeamRole[];
    /**
     * When set, a type that inherits through a parent system ALSO returns the
     * children reachable through the teams' roles on their systems, resolved at
     * this action (any/all by the edge's kind). Omitted: direct grants only.
     */
    inheritedAction?: TeamAccessAction;
  }): Promise<string[]> {
    if (teamIds.length === 0 || relations.length === 0) return [];
    const rows = await this.db
      .selectDistinct({ objectId: schema.relationTuple.objectId })
      .from(schema.relationTuple)
      .where(
        and(
          eq(schema.relationTuple.subjectType, "team"),
          inArray(schema.relationTuple.subjectId, teamIds),
          eq(schema.relationTuple.objectType, objectType),
          inArray(schema.relationTuple.relation, relations),
          ne(schema.relationTuple.objectId, TYPE_OBJECT_ID),
        ),
      );
    const direct = rows.map((r) => r.objectId);
    if (!inheritedAction) return direct;
    const inherited = await this.listInheritedObjectIds({
      objectType,
      teamIds,
      action: inheritedAction,
    });
    return [...new Set([...direct, ...inherited])];
  }

  /**
   * Every child object of a type that the teams reach THROUGH their roles on
   * its linked systems at `action` (read: any linked system; operate/manage:
   * any for an `operational` edge, every one for a `configuration` edge).
   * Direct grants on the child are not included. Three set-based reads: the
   * systems the teams hold the role on, the owning plugin's `childrenOf` for
   * them, and (all-semantics only) its `parentsOf` for the candidates.
   */
  async listInheritedObjectIds({
    objectType,
    teamIds,
    action,
  }: {
    objectType: string;
    teamIds: string[];
    action: TeamAccessAction;
  }): Promise<string[]> {
    const edge = this.inheritance?.get(objectType);
    if (!edge || teamIds.length === 0) return [];
    const parentIds = await this.listObjectsForTeams({
      objectType: edge.parentType,
      teamIds,
      relations: [...teamRolesSatisfying({ action })],
    });
    if (parentIds.length === 0) return [];
    const children = await edge.childrenOf({ parentIds });
    const candidates = [...new Set([...children.values()].flat())];
    if (action === "read" || edge.kind === "operational") return candidates;
    // Configuration child, write action: every linked system must be covered.
    const covered = new Set(parentIds);
    const links = await edge.parentsOf({ childIds: candidates });
    return candidates.filter((id) => {
      const linked = links.get(id) ?? [];
      return linked.length > 0 && linked.every((p) => covered.has(p));
    });
  }

  /**
   * What a team "also covers": for every inheritance edge, how many child
   * objects (incidents, checks, SLOs, ...) are attached to the systems the team
   * holds ANY role on (read semantics: any linked system). Backs the Teams
   * page, together with the parent types (the platform's "systems") so the UI
   * never hard-codes them. Reads the team's parent ids once per parent type,
   * then ONE `childrenOf` per registered edge; edges with no children are
   * omitted.
   */
  async listInheritedCoverage({
    teamId,
  }: {
    teamId: string;
  }): Promise<{
    parentTypes: string[];
    covers: Array<{ resourceType: string; count: number }>;
  }> {
    const edges = this.inheritance?.list() ?? [];
    if (edges.length === 0) return { parentTypes: [], covers: [] };
    const parentIdsByType = new Map<string, string[]>();
    for (const parentType of new Set(edges.map((e) => e.parentType))) {
      parentIdsByType.set(
        parentType,
        await this.listObjectsForTeams({
          objectType: parentType,
          teamIds: [teamId],
          relations: [...TEAM_ROLES],
        }),
      );
    }
    const coverage: Array<{ resourceType: string; count: number }> = [];
    for (const edge of edges) {
      const parentIds = parentIdsByType.get(edge.parentType) ?? [];
      if (parentIds.length === 0) continue;
      const children = await edge.childrenOf({ parentIds });
      const count = new Set([...children.values()].flat()).size;
      if (count > 0) coverage.push({ resourceType: edge.childType, count });
    }
    return {
      parentTypes: [...parentIdsByType.keys()].toSorted(),
      covers: coverage.toSorted((a, b) =>
        a.resourceType.localeCompare(b.resourceType),
      ),
    };
  }

  /**
   * The owning team (relation `owner`) of each object, with its name. Objects
   * without an owner are omitted, unless `fallbackToEditors` is set: then an
   * object with no owner reports the editor team that sorts first by name (so
   * the answer is stable), tagged `relation: "editor"`. One query joined to
   * `team`, whichever way it is called.
   */
  async getObjectOwners({
    objectType,
    objectIds,
    fallbackToEditors = false,
  }: {
    objectType: string;
    objectIds: string[];
    fallbackToEditors?: boolean;
  }): Promise<ObjectOwner[]> {
    if (objectIds.length === 0) return [];
    const rows = await this.db
      .select({
        objectId: schema.relationTuple.objectId,
        teamId: schema.team.id,
        teamName: schema.team.name,
        relation: schema.relationTuple.relation,
      })
      .from(schema.relationTuple)
      .innerJoin(schema.team, eq(schema.team.id, schema.relationTuple.subjectId))
      .where(
        and(
          eq(schema.relationTuple.objectType, objectType),
          inArray(schema.relationTuple.objectId, objectIds),
          fallbackToEditors
            ? inArray(schema.relationTuple.relation, ["owner", "editor"])
            : eq(schema.relationTuple.relation, "owner"),
          eq(schema.relationTuple.subjectType, "team"),
        ),
      );
    return pickObjectTeams({ rows, fallbackToEditors });
  }

  /**
   * Every TEAM-PRIVATE object id of a type: objects carrying the privacy marker
   * and, for a type that inherits through a parent system, every child whose
   * linked systems are ALL private (a private system makes what is attached to
   * it private). Backs the anonymous privacy filter.
   *
   * The direct read is one query served by the `relation_tuple_by_subject`
   * index (`public`, `*`, objectType, relation); the inherited part adds the
   * owning plugin's `childrenOf` and `parentsOf` (two set-based reads) and only
   * runs when the parent type has private objects.
   */
  async listPrivateObjectIds({
    objectType,
  }: {
    objectType: string;
  }): Promise<string[]> {
    const own = await this.listMarkedPrivateIds({ objectType });
    const edge = this.inheritance?.get(objectType);
    if (!edge) return own;
    const privateParents = await this.listMarkedPrivateIds({
      objectType: edge.parentType,
    });
    if (privateParents.length === 0) return own;
    const children = await edge.childrenOf({ parentIds: privateParents });
    const candidates = [...new Set([...children.values()].flat())];
    if (candidates.length === 0) return own;
    const links = await edge.parentsOf({ childIds: candidates });
    const privateSet = new Set(privateParents);
    const inherited = candidates.filter((id) => {
      const linked = links.get(id) ?? [];
      return linked.length > 0 && linked.every((p) => privateSet.has(p));
    });
    return [...new Set([...own, ...inherited])];
  }

  private async listMarkedPrivateIds({
    objectType,
  }: {
    objectType: string;
  }): Promise<string[]> {
    const rows = await this.db
      .select({ objectId: schema.relationTuple.objectId })
      .from(schema.relationTuple)
      .where(
        and(
          eq(schema.relationTuple.subjectType, PUBLIC_SUBJECT_TYPE),
          eq(schema.relationTuple.subjectId, PUBLIC_SUBJECT_ID),
          eq(schema.relationTuple.objectType, objectType),
          eq(schema.relationTuple.relation, PRIVATE_RELATION),
        ),
      );
    return rows.map((r) => r.objectId);
  }

  /**
   * Does the caller belong to a team holding ANY access grant of the required
   * level on a concrete object of this type? Powers the G11 categorical-403.
   *
   * For a type that inherits through a parent system, a role satisfying the
   * level on ANY concrete object of the parent type also counts: the team can
   * reach children of that system (and create them) even before one exists.
   * Still ONE query (an OR over the type's own relations and the parent's).
   */
  async hasAnyTypeGrant({
    objectType,
    userTeamIds,
    action,
    includeCreator = false,
  }: {
    objectType: string;
    userTeamIds: string[];
    action: TeamAccessAction;
    /**
     * Also count a type-level `creator` (create-capability) grant, and stop
     * excluding the type object id. Used by the `type-scoped` gate so a team
     * member who may CREATE the type is authorized for its authoring utilities
     * before they own any concrete instance. Default false preserves the
     * list/record post-filter semantics (a creator who owns nothing has nothing
     * to list, so must not read as "has a grant" there).
     */
    includeCreator?: boolean;
  }): Promise<boolean> {
    if (userTeamIds.length === 0) return false;
    const base = teamRolesSatisfying({ action });
    const need = includeCreator ? [...base, "creator"] : [...base];
    const edge = this.inheritance?.get(objectType);
    const [row] = await this.db
      .select({ objectId: schema.relationTuple.objectId })
      .from(schema.relationTuple)
      .where(
        and(
          eq(schema.relationTuple.subjectType, "team"),
          inArray(schema.relationTuple.subjectId, userTeamIds),
          or(
            and(
              eq(schema.relationTuple.objectType, objectType),
              // Concrete-object grants (viewer/responder/editor/owner) live on
              // real ids; the `creator` grant lives on the type object id
              // (`*`). Only exclude the type id when we are NOT counting
              // creator grants.
              includeCreator
                ? undefined
                : ne(schema.relationTuple.objectId, TYPE_OBJECT_ID),
              inArray(schema.relationTuple.relation, need),
            ),
            edge
              ? and(
                  eq(schema.relationTuple.objectType, edge.parentType),
                  ne(schema.relationTuple.objectId, TYPE_OBJECT_ID),
                  inArray(schema.relationTuple.relation, [...base]),
                )
              : undefined,
          ),
        ),
      )
      .limit(1);
    return !!row;
  }

  /**
   * The distinct resource types the given teams can act on as a MANAGER: either
   * a `creator` grant (may create the type) or an `editor`/`owner` grant on at
   * least one concrete object of the type (may manage an existing one). Powers
   * the frontend nav/route/page "should this management surface be visible?"
   * gate for team-scoped users who hold no global manage rule.
   *
   * `action: "read"` widens it to any viewer/responder/editor/owner grant on a
   * concrete object (a read-only team member), `"operate"` to responder and up,
   * and `objectGrantsOnly` drops the type-wide `creator` grant: together they
   * answer "does a team grant cover at least one object of this type at this
   * action", which is what a bulk-by-parent read needs to be reachable.
   *
   * INHERITED types are included: a role satisfying the action on a concrete
   * parent object (a system) makes every child type registered against that
   * parent reachable (a Viewer on any system reaches the incidents surface).
   */
  async manageableTypesForTeams({
    userTeamIds,
    action = "manage",
    objectGrantsOnly = false,
  }: {
    userTeamIds: string[];
    action?: TeamAccessAction;
    objectGrantsOnly?: boolean;
  }): Promise<string[]> {
    if (userTeamIds.length === 0) return [];
    const relations = relationsForTypeGrants({ action, objectGrantsOnly });
    const rows = await this.db
      .select({
        objectType: schema.relationTuple.objectType,
        typeLevel: sql<boolean>`${schema.relationTuple.objectId} <> ${TYPE_OBJECT_ID}`,
      })
      .from(schema.relationTuple)
      .where(
        and(
          eq(schema.relationTuple.subjectType, "team"),
          inArray(schema.relationTuple.subjectId, userTeamIds),
          inArray(schema.relationTuple.relation, relations),
          objectGrantsOnly
            ? ne(schema.relationTuple.objectId, TYPE_OBJECT_ID)
            : undefined,
        ),
      );
    const types = new Set(rows.map((r) => r.objectType));
    // Concrete object grants only: a type-wide `creator` grant on the parent
    // type reaches no child. (`typeLevel` is true for a concrete object row.)
    const concreteTypes = new Set(
      rows.filter((r) => r.typeLevel).map((r) => r.objectType),
    );
    for (const edge of this.inheritance?.list() ?? []) {
      if (concreteTypes.has(edge.parentType)) types.add(edge.childType);
    }
    return [...types];
  }

  /**
   * The types the given teams hold grants on, at every level, from ONE query:
   * roles on concrete objects for `read` / `operate` / `manage` (a role on a
   * parent object also reaches every type that inherits from it), the type-wide
   * `creator` grant for `create`.
   */
  async grantTypesOfTeams({
    userTeamIds,
  }: {
    userTeamIds: string[];
  }): Promise<Record<TeamAccessAction | "create", string[]>> {
    const rows =
      userTeamIds.length === 0
        ? []
        : await this.db
            .selectDistinct({
              objectType: schema.relationTuple.objectType,
              relation: schema.relationTuple.relation,
              concrete: sql<boolean>`${schema.relationTuple.objectId} <> ${TYPE_OBJECT_ID}`,
            })
            .from(schema.relationTuple)
            .where(
              and(
                eq(schema.relationTuple.subjectType, "team"),
                inArray(schema.relationTuple.subjectId, userTeamIds),
              ),
            );
    const edges = this.inheritance?.list() ?? [];
    const typesAt = (action: TeamAccessAction): string[] => {
      const types = new Set(
        rows
          .filter((row) => row.concrete && teamRoleSatisfies({ role: row.relation, action }))
          .map((row) => row.objectType),
      );
      for (const edge of edges) {
        if (types.has(edge.parentType)) types.add(edge.childType);
      }
      return [...types];
    };
    return {
      read: typesAt("read"),
      operate: typesAt("operate"),
      manage: typesAt("manage"),
      create: [
        ...new Set(
          rows
            .filter((row) => !row.concrete && row.relation === "creator")
            .map((row) => row.objectType),
        ),
      ],
    };
  }

  /** Teams (of the caller's) that may CREATE the given type. */
  async creatorTeamIds({
    objectType,
    userTeamIds,
  }: {
    objectType: string;
    userTeamIds: string[];
  }): Promise<string[]> {
    if (userTeamIds.length === 0) return [];
    const rows = await this.db
      .select({ subjectId: schema.relationTuple.subjectId })
      .from(schema.relationTuple)
      .where(
        and(
          eq(schema.relationTuple.objectType, objectType),
          eq(schema.relationTuple.objectId, TYPE_OBJECT_ID),
          eq(schema.relationTuple.relation, "creator"),
          eq(schema.relationTuple.subjectType, "team"),
          inArray(schema.relationTuple.subjectId, userTeamIds),
        ),
      );
    return rows.map((r) => r.subjectId);
  }

  // ---- writes -------------------------------------------------------------

  /**
   * Set a team's access relation on an object to exactly `relation` (replacing
   * any other viewer/responder/editor/owner it has there). Use for the team
   * role editor. There is ONE owning team per object: making a team the owner
   * moves the previous owner to editor (it keeps managing, it just stops being
   * the one that may share).
   */
  async setTeamRelation({
    objectType,
    objectId,
    teamId,
    relation,
    requireTeam = false,
  }: {
    objectType: string;
    objectId: string;
    teamId: string;
    relation: Relation;
    /** Refuse (with {@link TeamNotFoundError}) a team that does not exist. */
    requireTeam?: boolean;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      await lockObject({ tx, objectType, objectId });
      if (requireTeam) await lockTeam({ tx, teamId });
      await tx
        .delete(schema.relationTuple)
        .where(
          and(
            eq(schema.relationTuple.objectType, objectType),
            eq(schema.relationTuple.objectId, objectId),
            eq(schema.relationTuple.subjectType, "team"),
            eq(schema.relationTuple.subjectId, teamId),
            inArray(schema.relationTuple.relation, [...READ_RELATIONS]),
          ),
        );
      if (relation === "owner") {
        await demoteOtherOwners({ tx, objectType, objectId, teamId });
      }
      // Only the same row may already exist. A second owner is an error and
      // must not be swallowed: the team's old role is deleted by now.
      await tx
        .insert(schema.relationTuple)
        .values({
          objectType,
          objectId,
          relation,
          subjectType: "team",
          subjectId: teamId,
        })
        .onConflictDoNothing({ target: tupleKey });
    });
  }

  /** Remove all of a team's access relations on an object. */
  async removeTeamFromObject({
    objectType,
    objectId,
    teamId,
  }: {
    objectType: string;
    objectId: string;
    teamId: string;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      await lockObject({ tx, objectType, objectId });
      await tx
        .delete(schema.relationTuple)
        .where(
          and(
            eq(schema.relationTuple.objectType, objectType),
            eq(schema.relationTuple.objectId, objectId),
            eq(schema.relationTuple.subjectType, "team"),
            eq(schema.relationTuple.subjectId, teamId),
            // Roles only: the create right is changed by setCreator alone.
            inArray(schema.relationTuple.relation, [...READ_RELATIONS]),
          ),
        );
    });
  }

  /**
   * Set object privacy. `isPublic: true` (the default) removes the private
   * marker so the global RBAC path is open; `isPublic: false` writes the private
   * marker, closing the global path (team grants only).
   */
  async setObjectPublic({
    objectType,
    objectId,
    isPublic,
  }: {
    objectType: string;
    objectId: string;
    isPublic: boolean;
  }): Promise<void> {
    await (isPublic
      ? this.db
          .delete(schema.relationTuple)
          .where(
            and(
              eq(schema.relationTuple.objectType, objectType),
              eq(schema.relationTuple.objectId, objectId),
              eq(schema.relationTuple.relation, PRIVATE_RELATION),
              eq(schema.relationTuple.subjectType, PUBLIC_SUBJECT_TYPE),
            ),
          )
      : this.db
          .insert(schema.relationTuple)
          .values({
            objectType,
            objectId,
            relation: PRIVATE_RELATION,
            subjectType: PUBLIC_SUBJECT_TYPE,
            subjectId: PUBLIC_SUBJECT_ID,
          })
          .onConflictDoNothing());
  }

  /** Grant/revoke a team's create-capability for a type. */
  async setCreator({
    objectType,
    teamId,
    allowed,
    requireTeam = false,
  }: {
    objectType: string;
    teamId: string;
    allowed: boolean;
    /** Refuse (with {@link TeamNotFoundError}) a team that does not exist. */
    requireTeam?: boolean;
  }): Promise<void> {
    await (allowed
      ? this.db.transaction(async (tx) => {
          if (requireTeam) await lockTeam({ tx, teamId });
          await tx
            .insert(schema.relationTuple)
            .values({
              objectType,
              objectId: TYPE_OBJECT_ID,
              relation: "creator",
              subjectType: "team",
              subjectId: teamId,
            })
            .onConflictDoNothing();
        })
      : this.db
          .delete(schema.relationTuple)
          .where(
            and(
              eq(schema.relationTuple.objectType, objectType),
              eq(schema.relationTuple.objectId, TYPE_OBJECT_ID),
              eq(schema.relationTuple.relation, "creator"),
              eq(schema.relationTuple.subjectType, "team"),
              eq(schema.relationTuple.subjectId, teamId),
            ),
          ));
  }

  /**
   * Record ownership of a freshly-created object: the team gets `owner` (the
   * object stays team-managed but globally readable by default). When not
   * public, the private marker is written too.
   */
  async setOwner({
    objectType,
    objectId,
    teamId,
    isPublic,
  }: {
    objectType: string;
    objectId: string;
    teamId: string;
    isPublic: boolean;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      await lockObject({ tx, objectType, objectId });
      await demoteOtherOwners({ tx, objectType, objectId, teamId });
      // Clear any lower relation this team already holds on the object so it
      // ends up with exactly one access relation (owner), mirroring
      // setTeamRelation.
      await tx
        .delete(schema.relationTuple)
        .where(
          and(
            eq(schema.relationTuple.objectType, objectType),
            eq(schema.relationTuple.objectId, objectId),
            eq(schema.relationTuple.subjectType, "team"),
            eq(schema.relationTuple.subjectId, teamId),
            inArray(schema.relationTuple.relation, [...READ_RELATIONS]),
          ),
        );
      await tx
        .insert(schema.relationTuple)
        .values({
          objectType,
          objectId,
          relation: "owner",
          subjectType: "team",
          subjectId: teamId,
        })
        .onConflictDoNothing();
      if (!isPublic) {
        await tx
          .insert(schema.relationTuple)
          .values({
            objectType,
            objectId,
            relation: PRIVATE_RELATION,
            subjectType: PUBLIC_SUBJECT_TYPE,
            subjectId: PUBLIC_SUBJECT_ID,
          })
          .onConflictDoNothing();
      }
    });
  }

  /**
   * Keep what is attached to an object private when the object goes away.
   *
   * A child's privacy and its teams can come from its linked parents alone, so
   * deleting a parent would open the child to everybody and lock its teams out.
   * Every child that is private right now therefore gets its OWN privacy marker,
   * and the parent's teams get, directly, the role they reach through their
   * systems today: nobody gains anything. A role a team already holds is never
   * lowered, and an object keeps its one owner (a second one becomes editor).
   *
   * MUST run while the links and the parent's tuples still exist. Idempotent.
   * Throws when a contributor cannot name its links: the caller must then not
   * delete the parent.
   */
  async keepChildrenPrivate({
    objectType,
    objectId,
  }: {
    objectType: string;
    objectId: string;
  }): Promise<GrantChange[]> {
    const childTypes = this.inheritance?.childTypesOf(objectType) ?? [];
    if (childTypes.length === 0) return [];
    const teamIds = await this.listTeamsOn({ objectType, objectIds: [objectId] });
    const changes: GrantChange[] = [];
    for (const childType of childTypes) {
      const children = await this.inheritance
        ?.get(childType)
        ?.childrenOf({ parentIds: [objectId] });
      const childIds = [...new Set([...(children?.values() ?? [])].flat())];
      const kept: string[] = [];
      for (let i = 0; i < childIds.length; i += WRITE_BATCH) {
        kept.push(
          ...(await this.keepPrivate({
            objectType: childType,
            objectIds: childIds.slice(i, i + WRITE_BATCH),
            teamIds,
          })),
        );
      }
      if (kept.length > 0) {
        changes.push({ objectType: childType, objectIds: kept, teamIds });
      }
    }
    return changes;
  }

  /**
   * The same for ONE child that is about to lose its last parent link by an
   * edit. MUST run while the links still exist. Returns nothing when the child
   * was not private.
   */
  async keepPrivateWhenUnlinked({
    objectType,
    objectId,
  }: {
    objectType: string;
    objectId: string;
  }): Promise<GrantChange | undefined> {
    const edge = this.inheritance?.get(objectType);
    if (!edge) return undefined;
    const links = await edge.parentsOf({ childIds: [objectId] });
    const teamIds = await this.listTeamsOn({
      objectType: edge.parentType,
      objectIds: links.get(objectId) ?? [],
    });
    const objectIds = await this.keepPrivate({
      objectType,
      objectIds: [objectId],
      teamIds,
    });
    return objectIds.length > 0 ? { objectType, objectIds, teamIds } : undefined;
  }

  /** The teams holding a role directly on any of these objects, sorted. */
  private async listTeamsOn({
    objectType,
    objectIds,
  }: {
    objectType: string;
    objectIds: string[];
  }): Promise<string[]> {
    if (objectIds.length === 0) return [];
    const rows = await this.db
      .selectDistinct({ teamId: schema.relationTuple.subjectId })
      .from(schema.relationTuple)
      .where(
        and(
          eq(schema.relationTuple.objectType, objectType),
          inArray(schema.relationTuple.objectId, objectIds),
          eq(schema.relationTuple.subjectType, "team"),
          inArray(schema.relationTuple.relation, [...TEAM_ROLES]),
        ),
      );
    return rows.map((row) => row.teamId).toSorted();
  }

  /** One batch of the two above; returns the ids that were private. */
  private async keepPrivate({
    objectType,
    objectIds,
    teamIds,
  }: {
    objectType: string;
    objectIds: string[];
    teamIds: string[];
  }): Promise<string[]> {
    const [own, inherited, owners] = await Promise.all([
      this.decisionTuples({ objectType, objectIds, userTeamIds: teamIds }),
      this.inheritedAccessFor({ objectType, objectIds, userTeamIds: teamIds }),
      this.getObjectOwners({ objectType, objectIds }),
    ]);
    const owned = new Set(owners.map((owner) => owner.objectId));
    const privateIds = objectIds.filter((id) =>
      isPrivateObject({
        tuples: own.get(id) ?? [],
        inherited: inherited.get(id),
      }),
    );
    if (privateIds.length === 0) return [];

    const roles: Array<{ objectId: string; teamId: string; role: TeamRole }> = [];
    for (const objectId of privateIds) {
      for (const teamId of teamIds) {
        const reached = inheritedTeamRole({
          inherited: inherited.get(objectId),
          teamId,
        });
        if (!reached) continue;
        const role = reached === "owner" && owned.has(objectId) ? "editor" : reached;
        // TEAM_ROLES is ordered from the weakest role to the strongest.
        const atLeast = new Set<string>(TEAM_ROLES.slice(TEAM_ROLES.indexOf(role)));
        const holdsIt = (own.get(objectId) ?? []).some(
          (tuple) => tuple.subjectId === teamId && atLeast.has(tuple.relation),
        );
        if (holdsIt) continue;
        if (role === "owner") owned.add(objectId);
        roles.push({ objectId, teamId, role });
      }
    }

    await this.db.transaction(async (tx) => {
      await tx
        .insert(schema.relationTuple)
        .values(
          privateIds.map((objectId) => ({
            objectType,
            objectId,
            relation: PRIVATE_RELATION,
            subjectType: PUBLIC_SUBJECT_TYPE,
            subjectId: PUBLIC_SUBJECT_ID,
          })),
        )
        .onConflictDoNothing();
      // One statement per team and role: a team holds exactly one role.
      const batches = new Map<string, typeof roles>();
      for (const entry of roles) {
        const key = `${entry.teamId}:${entry.role}`;
        batches.set(key, [...(batches.get(key) ?? []), entry]);
      }
      for (const batch of batches.values()) {
        const [{ teamId, role }] = batch;
        const ids = batch.map((entry) => entry.objectId);
        await tx
          .delete(schema.relationTuple)
          .where(
            and(
              eq(schema.relationTuple.objectType, objectType),
              inArray(schema.relationTuple.objectId, ids),
              eq(schema.relationTuple.subjectType, "team"),
              eq(schema.relationTuple.subjectId, teamId),
              inArray(schema.relationTuple.relation, [...TEAM_ROLES]),
            ),
          );
        await tx
          .insert(schema.relationTuple)
          .values(
            ids.map((objectId) => ({
              objectType,
              objectId,
              relation: role,
              subjectType: "team",
              subjectId: teamId,
            })),
          )
          .onConflictDoNothing();
      }
    });
    return privateIds;
  }

  /**
   * The private objects NOBODY could reach any more without `teamId`: they carry
   * the privacy marker, this team reaches them, and no other team does (directly
   * or through a linked system). Global rules do not open a private object, not
   * even an administrator's.
   *
   * With `object`, only the team's DIRECT role on that object is thought away
   * (it is being removed), which can also strand what is attached to it.
   * Otherwise every role of the team is (the team is being deleted).
   */
  async listPrivateObjectsOnlyReachedBy({
    teamId,
    object,
  }: {
    teamId: string;
    object?: { objectType: string; objectId: string };
  }): Promise<Array<{ objectType: string; objectId: string }>> {
    const goes = (role: { objectType: string; objectId: string; teamId: string }) =>
      role.teamId === teamId &&
      (!object ||
        (role.objectType === object.objectType && role.objectId === object.objectId));
    const marked = await this.db
      .select({
        objectType: schema.relationTuple.objectType,
        objectId: schema.relationTuple.objectId,
      })
      .from(schema.relationTuple)
      .where(
        and(
          eq(schema.relationTuple.subjectType, PUBLIC_SUBJECT_TYPE),
          eq(schema.relationTuple.subjectId, PUBLIC_SUBJECT_ID),
          eq(schema.relationTuple.relation, PRIVATE_RELATION),
          object
            ? or(
                and(
                  eq(schema.relationTuple.objectType, object.objectType),
                  eq(schema.relationTuple.objectId, object.objectId),
                ),
                inArray(
                  schema.relationTuple.objectType,
                  this.inheritance?.childTypesOf(object.objectType) ?? [],
                ),
              )
            : undefined,
        ),
      );
    const idsByType = new Map<string, string[]>();
    for (const { objectType, objectId } of marked) {
      const ids = idsByType.get(objectType);
      if (ids) ids.push(objectId);
      else idsByType.set(objectType, [objectId]);
    }
    const orphans: Array<{ objectType: string; objectId: string }> = [];
    for (const [objectType, allIds] of idsByType) {
      for (let i = 0; i < allIds.length; i += WRITE_BATCH) {
        const objectIds = allIds.slice(i, i + WRITE_BATCH);
        const direct = await this.teamsOn({ objectType, objectIds });
        const edge = this.inheritance?.get(objectType);
        const links = edge
          ? await edge.parentsOf({ childIds: objectIds })
          : new Map<string, string[]>();
        const parentIds = [...new Set([...links.values()].flat())];
        const onParents = edge
          ? await this.teamsOn({
              objectType: edge.parentType,
              objectIds: parentIds,
            })
          : new Map<string, Set<string>>();
        for (const objectId of objectIds) {
          const roles = [
            ...[...(direct.get(objectId) ?? [])].map((id) => ({
              objectType,
              objectId,
              teamId: id,
            })),
            ...(links.get(objectId) ?? []).flatMap((parentId) =>
              [...(onParents.get(parentId) ?? [])].map((id) => ({
                objectType: edge?.parentType ?? objectType,
                objectId: parentId,
                teamId: id,
              })),
            ),
          ];
          if (roles.length > 0 && roles.every((role) => goes(role))) {
            orphans.push({ objectType, objectId });
          }
        }
      }
    }
    return orphans;
  }

  /** The teams holding any role directly on each object. */
  private async teamsOn({
    objectType,
    objectIds,
  }: {
    objectType: string;
    objectIds: string[];
  }): Promise<Map<string, Set<string>>> {
    const byObject = new Map<string, Set<string>>();
    if (objectIds.length === 0) return byObject;
    const rows = await this.db
      .select({
        objectId: schema.relationTuple.objectId,
        teamId: schema.relationTuple.subjectId,
      })
      .from(schema.relationTuple)
      .where(
        and(
          eq(schema.relationTuple.objectType, objectType),
          inArray(schema.relationTuple.objectId, objectIds),
          eq(schema.relationTuple.subjectType, "team"),
          inArray(schema.relationTuple.relation, [...TEAM_ROLES]),
        ),
      );
    for (const { objectId, teamId } of rows) {
      const teams = byObject.get(objectId) ?? new Set<string>();
      teams.add(teamId);
      byObject.set(objectId, teams);
    }
    return byObject;
  }

  /** Cascade: drop every tuple for a deleted team. */
  async deleteTeamTuples(teamId: string): Promise<void> {
    await this.db
      .delete(schema.relationTuple)
      .where(
        and(
          eq(schema.relationTuple.subjectType, "team"),
          eq(schema.relationTuple.subjectId, teamId),
        ),
      );
  }

  // ---- reads for the admin UI --------------------------------------------

  /** Team relations + public flag on an object (powers "Who can manage this"). */
  async listObjectRelations({
    objectType,
    objectId,
  }: {
    objectType: string;
    objectId: string;
  }): Promise<{
    teams: Array<{ teamId: string; relation: string }>;
    isPublic: boolean;
  }> {
    const tuples = await this.rowsForObject(objectType, objectId);
    const isPrivate = tuples.some(
      (t) =>
        t.subjectType === PUBLIC_SUBJECT_TYPE && t.relation === PRIVATE_RELATION,
    );
    return {
      teams: tuples
        .filter((t) => t.subjectType === "team" && READ_RELATIONS.has(t.relation))
        .map((t) => ({ teamId: t.subjectId, relation: t.relation })),
      isPublic: !isPrivate,
    };
  }

  /**
   * Batched variant of {@link listObjectRelations}: resolves team grants and the
   * privacy marker for MANY objects of ONE type in a SINGLE query, so a table
   * can render an owner indicator per row without an N+1. Every requested id
   * gets an entry back — an id with no tuples returns an empty team list and
   * `isPublic: true` (the default-open state).
   */
  async listObjectRelationsBulk({
    objectType,
    objectIds,
  }: {
    objectType: string;
    objectIds: string[];
  }): Promise<
    Array<{
      objectId: string;
      teams: Array<{ teamId: string; relation: string }>;
      isPublic: boolean;
    }>
  > {
    if (objectIds.length === 0) return [];
    const rows = await this.db
      .select({
        objectId: schema.relationTuple.objectId,
        relation: schema.relationTuple.relation,
        subjectType: schema.relationTuple.subjectType,
        subjectId: schema.relationTuple.subjectId,
      })
      .from(schema.relationTuple)
      .where(
        and(
          eq(schema.relationTuple.objectType, objectType),
          inArray(schema.relationTuple.objectId, objectIds),
        ),
      );
    const byObject = new Map<
      string,
      Array<{ relation: string; subjectType: string; subjectId: string }>
    >();
    for (const row of rows) {
      const list = byObject.get(row.objectId);
      if (list) list.push(row);
      else byObject.set(row.objectId, [row]);
    }
    return objectIds.map((objectId) => {
      const tuples = byObject.get(objectId) ?? [];
      const isPrivate = tuples.some(
        (t) =>
          t.subjectType === PUBLIC_SUBJECT_TYPE &&
          t.relation === PRIVATE_RELATION,
      );
      return {
        objectId,
        teams: tuples
          .filter(
            (t) => t.subjectType === "team" && READ_RELATIONS.has(t.relation),
          )
          .map((t) => ({ teamId: t.subjectId, relation: t.relation })),
        isPublic: !isPrivate,
      };
    });
  }

  /** Concrete-object grants held by a team (powers the Teams-page grant list). */
  async listSubjectRelations({
    teamId,
  }: {
    teamId: string;
  }): Promise<
    Array<{ objectType: string; objectId: string; relation: string }>
  > {
    const rows = await this.db
      .select({
        objectType: schema.relationTuple.objectType,
        objectId: schema.relationTuple.objectId,
        relation: schema.relationTuple.relation,
      })
      .from(schema.relationTuple)
      .where(
        and(
          eq(schema.relationTuple.subjectType, "team"),
          eq(schema.relationTuple.subjectId, teamId),
          ne(schema.relationTuple.objectId, TYPE_OBJECT_ID),
          inArray(schema.relationTuple.relation, [...READ_RELATIONS]),
        ),
      );
    return rows;
  }

  /**
   * How many parent objects (the platform's "systems") each team looks after:
   * distinct concrete objects of any parent type on which the team holds a role.
   * ONE grouped query for all `teamIds`, so a list of teams never costs a query
   * per row. Teams with none are absent from the map (read it with `?? 0`).
   */
  async countParentObjectsByTeam({
    teamIds,
    parentTypes,
  }: {
    teamIds: readonly string[];
    parentTypes: readonly string[];
  }): Promise<Map<string, number>> {
    if (teamIds.length === 0 || parentTypes.length === 0) return new Map();
    const rows = await this.db
      .select({
        teamId: schema.relationTuple.subjectId,
        count: sql<number>`count(distinct ${schema.relationTuple.objectType} || ':' || ${schema.relationTuple.objectId})`,
      })
      .from(schema.relationTuple)
      .where(
        and(
          eq(schema.relationTuple.subjectType, "team"),
          inArray(schema.relationTuple.subjectId, [...teamIds]),
          inArray(schema.relationTuple.objectType, [...parentTypes]),
          ne(schema.relationTuple.objectId, TYPE_OBJECT_ID),
          inArray(schema.relationTuple.relation, [...READ_RELATIONS]),
        ),
      )
      .groupBy(schema.relationTuple.subjectId);
    return new Map(rows.map((row) => [row.teamId, Number(row.count)]));
  }

  /** Resource types a team may create (creator tuples). */
  async listCreateGrants({ teamId }: { teamId: string }): Promise<string[]> {
    const rows = await this.db
      .select({ objectType: schema.relationTuple.objectType })
      .from(schema.relationTuple)
      .where(
        and(
          eq(schema.relationTuple.objectId, TYPE_OBJECT_ID),
          eq(schema.relationTuple.relation, "creator"),
          eq(schema.relationTuple.subjectType, "team"),
          eq(schema.relationTuple.subjectId, teamId),
        ),
      );
    return rows.map((r) => r.objectType);
  }
}
