import {
  createCollapseKeyBuilder,
  defineAlertType,
} from "@checkstack/notification-common";
import { catalogSystemTarget } from "@checkstack/catalog-common";
import { pluginMetadata } from "./plugin-metadata";

export const dependencyUpstreamCollapseKey = createCollapseKeyBuilder({ plugin: pluginMetadata, id: "upstream" });

export const dependencyAlertType = defineAlertType({
  plugin: pluginMetadata,
  id: "impact",
  about: [catalogSystemTarget],
  display: {
    title: "Dependency impact",
    description: "A system's upstream dependencies becoming unhealthy.",
    iconName: "Network",
  },
  replacesSpecLocalIds: ["system", "group"],
});

