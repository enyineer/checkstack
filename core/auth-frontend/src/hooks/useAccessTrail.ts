import { useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import {
  toParentRefs,
  type InheritedFrom,
  type ParentRef,
  type ParentRelations,
  type TeamRelation,
} from "../lib/inherited-access.logic";

export interface UseAccessTrailParams {
  /** Qualified type of the object, e.g. "incident.incident". */
  objectType: string;
  objectId: string;
  /** For an object that follows its systems: which ones (ids; names resolved). */
  inheritedFrom?: InheritedFrom;
  /** Skip every query (for a surface that only needs the trail when it is open). */
  enabled?: boolean;
}

export interface UseAccessTrailResult {
  loading: boolean;
  error: boolean;
  /** The parents with resolved names (empty without `inheritedFrom`). */
  parents: ParentRef[];
  /** Teams with a DIRECT role on the object. */
  direct: TeamRelation[];
  /** Undefined until loaded; false means the object carries the privacy marker. */
  isPublic: boolean | undefined;
  /** The parents' team roles, one entry per parent. */
  parentRelations: ParentRelations[];
}

/**
 * Everything a surface needs to explain WHY a caller has or lacks access to an
 * object: its own team grants and the grants on the systems it follows. Two
 * set-based queries (one for the object, one bulk for ALL parents), both
 * visibility-scoped by the backend (a caller sees grants of teams they belong
 * to, or all of them with `auth.teams.read`). Safe to mount once per detail
 * page; do not mount per table row.
 */
export function useAccessTrail({
  objectType,
  objectId,
  inheritedFrom,
  enabled = true,
}: UseAccessTrailParams): UseAccessTrailResult {
  const authClient = usePluginClient(AuthApi);
  const parentType = inheritedFrom?.parentType;
  const parentIdKey = (inheritedFrom?.parentIds ?? []).toSorted().join(",");
  const parentIds = useMemo(
    () => [...new Set(parentIdKey ? parentIdKey.split(",") : [])],
    [parentIdKey],
  );

  const own = authClient.listObjectRelations.useGatedQuery(
    { objectType, objectId },
    { enabled: enabled && !!objectId },
  );
  const parentQuery = authClient.listObjectRelationsBulk.useGatedQuery(
    { objectType: parentType ?? "", objectIds: parentIds },
    { enabled: enabled && !!parentType && parentIds.length > 0 },
  );

  const names = authClient.resolveResourceNames.useGatedQuery(
    { resourceType: parentType ?? "", resourceIds: parentIds },
    { enabled: enabled && !!parentType && parentIds.length > 0 },
  );
  // Names only label the parents (the ids are the fallback).
  const nameData = readyData(names);
  const parents = useMemo(
    () => toParentRefs({ parentIds, names: nameData?.names ?? {} }),
    [parentIds, nameData],
  );
  const ownData = readyData(own);

  return {
    parents,
    loading: own.state === "loading" || parentQuery.state === "loading",
    // A failed (or denied) read is an error for the trail: never render it
    // as "no team has access".
    error:
      own.state === "error" ||
      parentQuery.state === "error" ||
      own.state === "denied" ||
      parentQuery.state === "denied",
    direct: ownData?.teams ?? [],
    isPublic: ownData?.isPublic,
    parentRelations: readyData(parentQuery)?.objects ?? [],
  };
}
