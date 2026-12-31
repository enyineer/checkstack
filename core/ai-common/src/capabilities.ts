import { defineCapabilities } from "@checkstack/common";
import { aiAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the AI platform plugin.
 *
 * Chatting is the core feature and widens nothing: the assistant (and an MCP
 * client) can only call tools the person's OWN access allows. So using it is a
 * `view` capability and every Viewer can chat. Changing what the assistant
 * remembers or which reusable prompts exist is configuration (`edit`), and the
 * tool projections are an admin concern.
 */
export const aiCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    useAssistant: {
      title: "Use the AI assistant",
      description:
        "Chat with the built-in assistant, use saved skills and recall its memory. The assistant can only use what your own access allows.",
      level: "view",
      rules: [aiAccess.chatUse, aiAccess.skillRead, aiAccess.memoryRead],
    },
    manageMemory: {
      title: "Manage AI memory",
      description:
        "Save and delete what the assistant remembers about your systems and your organization.",
      level: "edit",
      rules: [aiAccess.memoryManage],
      requires: ["useAssistant"],
    },
    manageSkills: {
      title: "Manage AI skills",
      description:
        "Create, edit and delete reusable prompts (skills) for the assistant.",
      level: "edit",
      rules: [aiAccess.skillManage],
      requires: ["useAssistant"],
    },
    manageSettings: {
      title: "Manage AI settings",
      description:
        "See which tools the assistant and MCP clients can use and change how tools are exposed.",
      level: "admin",
      rules: [aiAccess.toolsManage],
      requires: ["useAssistant"],
    },
  },
});
