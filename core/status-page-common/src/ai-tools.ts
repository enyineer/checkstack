import { defineAiToolRef } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * The hand-authored status-page AI tools. A contract names these refs
 * (`ai: { handTool: statusPageAiTools.<name> }`) and the backend registers each
 * tool under `ref.name`, so the name is declared exactly once.
 */
export const statusPageAiTools = {
  propose: defineAiToolRef({ pluginId: pluginMetadata.pluginId, name: "propose" }),
};
