import { defineAccessRule } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Change instance-wide problem settings (how long closed problems are kept).
 *
 * There is deliberately NO "read problems" rule: who may read a problem is
 * declared by its KIND (`defineProblemKind({ gate })`), e.g. system read for
 * health problems, the anomaly rule AND system read for anomaly problems.
 */
export const problemsSettingsAccess = defineAccessRule(pluginMetadata, {
  resource: "settings",
  level: "manage",
  description: "Change instance-wide problem settings such as how long closed problems are kept",
});

export const problemsAccess = {
  settings: problemsSettingsAccess,
};
