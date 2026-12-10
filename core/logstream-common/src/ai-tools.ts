import { defineAiToolRef } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * The hand-authored log stream AI tools. Hand tools exist only for cross-procedure
 * workflows (or logic a generated tool cannot express); everything else is
 * generated from the procedure's own `ai` declaration. A contract names these
 * refs (`ai: { handTool: logstreamAiTools.<name> }`) and the backend registers each tool
 * under `ref.name`, so the name is declared exactly once.
 */
export const logstreamAiTools = {
  setPatternMuted: defineAiToolRef({ pluginId: pluginMetadata.pluginId, name: "setPatternMuted" }),
};
