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
  propose: defineAiToolRef({ plugin: pluginMetadata, id: "propose" }),
  update: defineAiToolRef({ plugin: pluginMetadata, id: "update" }),
  listCapabilities: defineAiToolRef({ plugin: pluginMetadata, id: "listCapabilities" }),
  testScript: defineAiToolRef({ plugin: pluginMetadata, id: "testScript" }),
};
