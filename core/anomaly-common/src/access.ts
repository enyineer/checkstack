import { accessPair } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

export const anomalyAccess = {
  feed: accessPair(
    "anomaly_feed",
    {
      read: {
        description: "View anomaly feed and status badges",
        isDefault: true,
      },
      operate: {
        description: "Suppress and unsuppress anomalies",
      },
      manage: {
        description: "Manage anomaly configuration and noise floors",
      },
    },
    {
      pluginId: pluginMetadata.pluginId,
    }
  ),
};

export const anomalyAccessRules = [
  anomalyAccess.feed.read,
  anomalyAccess.feed.operate,
  anomalyAccess.feed.manage,
];
