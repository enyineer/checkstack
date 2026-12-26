import { useMemo } from "react";
import { useSlotExtensions } from "@checkstack/frontend-api";
import {
  FollowDetailsSlot,
  type FollowDetailsComponent,
} from "@checkstack/notification-common";

/** The detail panels contributed for a target type, by alert type id. */
export function useFollowDetails(
  targetTypeId: string,
): ReadonlyMap<string, FollowDetailsComponent> {
  const extensions = useSlotExtensions(FollowDetailsSlot);
  return useMemo(
    () =>
      new Map(
        extensions
          .flatMap((e) => (e.metadata ? [e.metadata] : []))
          .filter((m) => m.targetTypeId === targetTypeId)
          .map((m) => [m.alertTypeId, m.component]),
      ),
    [extensions, targetTypeId],
  );
}
