import {
  createCollapseKeyBuilder,
  createAlertTypeFactory,
} from "@checkstack/notification-common";
import { catalogSystemTarget } from "@checkstack/catalog-common";
import { pluginMetadata } from "./plugin-metadata";

export const dependencyUpstreamCollapseKey = createCollapseKeyBuilder(
  pluginMetadata,
  "upstream",
);

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

export const dependencyAlertType = defineAlertType({
  localId: "impact",
  about: [catalogSystemTarget],
  display: {
    title: "Dependency impact",
    description: "A system's upstream dependencies becoming unhealthy.",
    iconName: "Network",
  },
  replacesSpecLocalIds: ["system", "group"],
});

