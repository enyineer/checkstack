import { defineAccessRule } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Change instance-wide problem settings (how long closed problems are kept).
 *
 * There is deliberately NO "read problems" rule: who may read a problem is
 * declared by its KIND (`defineProblemKind({ gate })`), e.g. system read for
 * health problems, the anomaly rule AND system read for anomaly problems.
 */
export const problemsSettingsAccess = defineAccessRule({
  plugin: pluginMetadata,
  resource: "settings", label: "Problem settings", labelPlural: "Problem settings",
  level: "manage",
  description: "Change instance-wide problem settings such as how long closed problems are kept",
});

/**
 * Assign or clear the responder of a problem (the person handling it). An
 * OPERATE rule: acting on an existing problem, not configuring. The per-problem
 * decision is the problem's kind read gate, enforced in the handler.
 */
export const problemsResponderAccess = defineAccessRule({
  plugin: pluginMetadata,
  resource: "responder", label: "Problem responder", labelPlural: "Problem responders",
  level: "operate",
  description: "Assign problem responders",
});

export const problemsAccess = {
  settings: problemsSettingsAccess,
  responder: problemsResponderAccess,
};
