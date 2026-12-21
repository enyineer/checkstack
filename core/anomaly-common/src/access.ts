import { defineAccessRule } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

export const anomalyAccess = {
  feed: {
    read: defineAccessRule(pluginMetadata, {
      resource: "anomaly_feed", label: "Anomaly",
      level: "read",
      description: "View anomaly feed and status badges",
    }),
    operate: defineAccessRule(pluginMetadata, {
      resource: "anomaly_feed", label: "Anomaly",
      level: "operate",
      description: "Suppress and unsuppress anomalies",
    }),
    manage: defineAccessRule(pluginMetadata, {
      resource: "anomaly_feed", label: "Anomaly",
      level: "manage",
      description: "Manage anomaly configuration and noise floors",
    }),
  },
};
