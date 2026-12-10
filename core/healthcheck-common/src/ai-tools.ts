import { defineAiToolRef } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * The hand-authored health-check AI tools. Hand tools exist only for cross-procedure
 * workflows (or logic a generated tool cannot express); everything else is
 * generated from the procedure's own `ai` declaration. A contract names these
 * refs (`ai: { handTool: healthcheckAiTools.<name> }`) and the backend registers each tool
 * under `ref.name`, so the name is declared exactly once.
 */
export const healthcheckAiTools = {
  propose: defineAiToolRef({ pluginId: pluginMetadata.pluginId, name: "propose" }),
  update: defineAiToolRef({ pluginId: pluginMetadata.pluginId, name: "update" }),
  listCapabilities: defineAiToolRef({ pluginId: pluginMetadata.pluginId, name: "listCapabilities" }),
  testScript: defineAiToolRef({ pluginId: pluginMetadata.pluginId, name: "testScript" }),
};
