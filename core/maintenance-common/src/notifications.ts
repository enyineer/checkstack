import {
  createCollapseKeyBuilder,
  createAlertTypeFactory,
  defineNotificationTarget,
  followRef,
  type FollowSubject,
} from "@checkstack/notification-common";
import { catalogSystemTarget } from "@checkstack/catalog-common";
import { pluginMetadata } from "./plugin-metadata";
import { maintenanceRoutes } from "./routes";
import { resolveRoute } from "@checkstack/common";

export const maintenanceCollapseKey = createCollapseKeyBuilder(
  pluginMetadata,
  "maintenance",
);

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

/**
 * A maintenance window people can follow on its own page. Its parents are the
 * systems it covers (passed with each notification and Follow button), so
 * following a system or group covers its maintenance.
 */
export const maintenanceTarget = defineNotificationTarget({
  pluginMetadata,
  localId: "maintenance",
  resourceKind: "maintenance",
  keyOf: ({ maintenanceId }: { maintenanceId: string; title: string }) => maintenanceId,
  labelOf: ({ title }: { maintenanceId: string; title: string }) => title,
  parents: { targetTypeId: catalogSystemTarget.targetTypeId },
  linkOf: (maintenanceId) => resolveRoute(maintenanceRoutes.routes.detail, { maintenanceId }),
});

export const maintenanceAlertType = defineAlertType({
  localId: "maintenance",
  about: [maintenanceTarget],
  display: {
    title: "Maintenance",
    description: "Maintenance windows scheduled, started, updated and completed.",
    iconName: "Wrench",
  },
  replacesSpecLocalIds: ["system", "group"],
});


/**
 * The follow subject of one maintenance window: the maintenance itself, with its affected
 * systems as parents. Used for BOTH dispatch (`about`) and the Follow button,
 * so "who gets this?" and "what does the button say?" read the same path: a
 * follow of one of those systems (or of their groups, via stored edges)
 * covers the maintenance, and the maintenance is readable when one of its systems is.
 */
export function maintenanceFollowSubject({
  maintenanceId,
  systemIds,
}: {
  maintenanceId: string;
  systemIds: readonly string[];
}): FollowSubject {
  return maintenanceAlertType.about(maintenanceTarget, maintenanceId, {
    parents: [...new Set(systemIds)].map((id) =>
      followRef(catalogSystemTarget, id),
    ),
  });
}
