import {
  createCollapseKeyBuilder,
  createSubjectKindBuilder,
  createAlertTypeFactory,
  defineNotificationTarget,
} from "@checkstack/notification-common";
import { pluginMetadata } from "./plugin-metadata";
import { satelliteRoutes } from "./routes";
import { resolveRoute } from "@checkstack/common";

/** A satellite as a subscribable notification resource. */
export interface SatelliteResource {
  satelliteId: string;
  satelliteName: string;
}

/**
 * Collapse key for satellite connectivity notifications.
 *
 * Keyed per satellite so a flapping link replaces its own previous notice
 * rather than stacking one per transition.
 */
export const satelliteCollapseKey = createCollapseKeyBuilder(
  pluginMetadata,
  "connection",
);

/**
 * The "satellite" target type. Resources are the rows of the satellites table;
 * satellite-backend registers them on boot and keeps them current on
 * create/rename/delete.
 */
export const satelliteTarget = defineNotificationTarget({
  pluginMetadata,
  localId: "satellite",
  resourceKind: "satellite",
  keyOf: ({ satelliteId }: SatelliteResource) => satelliteId,
  labelOf: ({ satelliteName }) => satelliteName,
  linkOf: () => resolveRoute(satelliteRoutes.routes.list),
});

/**
 * Names the satellite a notification is ABOUT, so a digest or a chat card can
 * group and label it without parsing the body.
 */
export const createSatelliteSubject = createSubjectKindBuilder(
  pluginMetadata,
  "satellite",
);

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

export const satelliteAlertType = defineAlertType({
  localId: "connectivity",
  about: [satelliteTarget],
  display: {
    title: "Satellite connectivity",
    description: "A satellite disconnecting or reconnecting.",
    iconName: "SatelliteDish",
  },
  replacesSpecLocalIds: ["connection"],
});
