import {
  createCollapseKeyBuilder,
  createAlertTypeFactory,
  defineNotificationTarget,
  followRef,
  type FollowSubject,
} from "@checkstack/notification-common";
import { catalogSystemTarget } from "@checkstack/catalog-common";
import { pluginMetadata } from "./plugin-metadata";
import { incidentRoutes } from "./routes";
import { resolveRoute } from "@checkstack/common";

export const incidentCollapseKey = createCollapseKeyBuilder(
  pluginMetadata,
  "incident",
);

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

/**
 * An incident people can follow on its own page. Its parents are the systems
 * it affects (passed with each notification and Follow button), so following
 * a system or group covers its incidents.
 */
export const incidentTarget = defineNotificationTarget({
  pluginMetadata,
  localId: "incident",
  resourceKind: "incident",
  keyOf: ({ incidentId }: { incidentId: string; title: string }) => incidentId,
  labelOf: ({ title }: { incidentId: string; title: string }) => title,
  parents: { targetTypeId: catalogSystemTarget.targetTypeId },
  linkOf: (incidentId) => resolveRoute(incidentRoutes.routes.detail, { incidentId }),
});

export const incidentAlertType = defineAlertType({
  localId: "incidents",
  about: [incidentTarget],
  display: {
    title: "Incidents",
    description: "Incidents reported, updated and resolved.",
    iconName: "AlertTriangle",
  },
  replacesSpecLocalIds: ["system", "group"],
});


/**
 * The follow subject of one incident: the incident itself, with its affected
 * systems as parents. Used for BOTH dispatch (`about`) and the Follow button,
 * so "who gets this?" and "what does the button say?" read the same path: a
 * follow of one of those systems (or of their groups, via stored edges)
 * covers the incident, and the incident is readable when one of its systems is.
 */
export function incidentFollowSubject({
  incidentId,
  systemIds,
}: {
  incidentId: string;
  systemIds: readonly string[];
}): FollowSubject {
  return incidentAlertType.about(incidentTarget, incidentId, {
    parents: [...new Set(systemIds)].map((id) =>
      followRef(catalogSystemTarget, id),
    ),
  });
}
