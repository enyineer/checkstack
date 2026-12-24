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
  label: "Dependency impact",
  things: "dependencies",
  description: "A system that another one depends on fails or recovers.",
  icon: "Network",
  replacesSpecLocalIds: ["system", "group"],
});

