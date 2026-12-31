import {
  catalogGroupTarget,
  catalogSystemTarget,
} from "@checkstack/catalog-common";
import { followRef, type FollowRef } from "@checkstack/notification-common";

/**
 * The follow refs of every system and group a catalog list shows, for ONE
 * `FollowStatesProvider` request. Systems first, then groups; the provider
 * de-duplicates.
 */
export function catalogFollowRefs({
  systemIds,
  groupIds,
}: {
  systemIds: readonly string[];
  groupIds: readonly string[];
}): FollowRef[] {
  return [
    ...systemIds.map((systemId) => followRef(catalogSystemTarget, systemId)),
    ...groupIds.map((groupId) => followRef(catalogGroupTarget, groupId)),
  ];
}
