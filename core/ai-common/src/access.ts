import { access } from "@checkstack/common";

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
  chatUse: access("chat", "read", "Use the in-app AI chat", {
    isDefault: true,
    pluginId: pluginMetadata.pluginId,
  }),
  /** Manage AI tool projections + introspect the registered tool set. Qualified id: `ai.tools.manage`. */
  toolsManage: access("tools", "manage", "Manage AI tool projections", {
    pluginId: pluginMetadata.pluginId,
  }),
  /**
   * Recall saved assistant memories. Qualified id: `ai.memory.read`. Gates the
   * `searchMemory` tool and the memory list RPC; entity-level gating for the
   * `system` tier rides on top via the per-system access resolver.
   */
  memoryRead: access("memory", "read", "Recall saved AI memories", {
    isDefault: true,
    pluginId: pluginMetadata.pluginId,
  }),
  /**
   * Save / delete assistant memories. Qualified id: `ai.memory.manage`. Gates the
   * `saveMemory` (mutate) and `deleteMemory` (destructive) tools and the delete
   * RPC. System-scoped writes additionally require access to the system.
   */
  memoryManage: access("memory", "manage", "Save and delete AI memories", {
    pluginId: pluginMetadata.pluginId,
  }),
  /**
   * Use (list + apply) AI skills - reusable prompt templates. Qualified id:
   * `ai.skill.read`. Granted to every signed-in user by default. Gates
   * `listSkills` and the skill pickers.
   */
  skillRead: access("skill", "read", "Use AI skills (reusable prompts)", {
    isDefault: true,
    pluginId: pluginMetadata.pluginId,
  }),
  /**
   * Create, edit and delete AI skills. Qualified id: `ai.skill.manage`. Not
   * granted by default. The handler additionally restricts edit/delete to the
   * skill's author (with an admin/privileged override for moderation); builtin
   * skills are never editable.
   */
  skillManage: access("skill", "manage", "Create, edit and delete AI skills", {
    pluginId: pluginMetadata.pluginId,
  }),
};

/**
 * All AI access rules for registration with the plugin system.
 */
export const aiAccessRules = [
  aiAccess.chatUse,
  aiAccess.toolsManage,
  aiAccess.memoryRead,
  aiAccess.memoryManage,
  aiAccess.skillRead,
  aiAccess.skillManage,
];
