import { defineAccessRule } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Access rules for the AI platform plugin.
 *
 * These rule IDs share a single vocabulary with OAuth scopes and the
 * `autoAuthMiddleware` access-rule checks: a tool that requires `ai.tools.manage`
 * is gated by exactly the same string the middleware enforces, so the surfaced
 * tool set can never widen what the principal could already do in the UI.
 *
 * Rules are `<noun>.<level>` only. Admins grant them through the capabilities in
 * `capabilities.ts` ("Use the AI assistant", "Manage AI memory", ...).
 */
export const aiAccess = {
  /**
   * Use the in-app AI chat. Qualified id: `ai.chat.read`. Granted to every
   * signed-in user by default: the assistant can only use tools the user's OWN
   * access allows, so chatting widens nothing.
   */
  chatUse: defineAccessRule({ plugin: pluginMetadata, resource: "chat", label: "AI chat", labelPlural: "AI chats", level: "read", description: "Use the in-app AI chat" }),
  /** Manage AI tool projections + introspect the registered tool set. Qualified id: `ai.tools.manage`. */
  toolsManage: defineAccessRule({ plugin: pluginMetadata, resource: "tools", label: "AI tool", labelPlural: "AI tools", level: "manage", description: "Manage AI tool projections" }),
  /**
   * Recall saved assistant memories. Qualified id: `ai.memory.read`. Gates the
   * `searchMemory` tool and the memory list RPC; entity-level gating for the
   * `system` tier rides on top via the per-system access resolver.
   */
  memoryRead: defineAccessRule({ plugin: pluginMetadata, resource: "memory", label: "AI memory", labelPlural: "AI memories", level: "read", description: "Recall saved AI memories" }),
  /**
   * Save / delete assistant memories. Qualified id: `ai.memory.manage`. Gates the
   * `saveMemory` (mutate) and `deleteMemory` (destructive) tools and the delete
   * RPC. System-scoped writes additionally require access to the system.
   */
  memoryManage: defineAccessRule({ plugin: pluginMetadata, resource: "memory", label: "AI memory", labelPlural: "AI memories", level: "manage", description: "Save and delete AI memories" }),
  /**
   * Use (list + apply) AI skills - reusable prompt templates. Qualified id:
   * `ai.skill.read`. Granted to every signed-in user by default. Gates
   * `listSkills` and the skill pickers.
   */
  skillRead: defineAccessRule({ plugin: pluginMetadata, resource: "skill", label: "AI skill", labelPlural: "AI skills", level: "read", description: "Use AI skills (reusable prompts)" }),
  /**
   * Create, edit and delete AI skills. Qualified id: `ai.skill.manage`. Not
   * granted by default. The handler additionally restricts edit/delete to the
   * skill's author (with an admin/privileged override for moderation); builtin
   * skills are never editable.
   */
  skillManage: defineAccessRule({ plugin: pluginMetadata, resource: "skill", label: "AI skill", labelPlural: "AI skills", level: "manage", description: "Create, edit and delete AI skills" }),
};
