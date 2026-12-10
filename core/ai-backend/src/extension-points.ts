import { createExtensionPoint } from "@checkstack/backend-api";
import type { AuthUser } from "@checkstack/backend-api";
import type { AiSkillDefinitionInput } from "@checkstack/ai-common";
import type { RegisteredAiTool } from "./tool-registry";
import type { AiGuidanceSection } from "./guidance";

/**
 * Hand-authored tools.
 *
 * Plugins register coarser/curated tools (e.g. `automation.propose`) here when
 * the model needs a different surface than raw CRUD. The tool name is qualified
 * with the registering plugin id before it reaches the registry. Everything else
 * a user can do is exposed automatically from the procedure's contract `ai`
 * metadata (see `contract-tools.ts`); there is no per-plugin projection call.
 */
export interface AiToolExtensionPoint {
  register<TInput, TOutput>(
    tool: RegisteredAiTool<TInput, TOutput>,
  ): void;
}

/**
 * Register a hand-authored AI tool (a curated composite beyond the tools
 * projected automatically from contract `ai` metadata).
 */
export const aiToolExtensionPoint = createExtensionPoint<AiToolExtensionPoint>(
  "ai.tool",
);

/**
 * Extension point for contributing builtin AI "skills" - reusable prompt
 * templates surfaced in the chat skill picker and the `ai_analyze` action
 * config. A contributor supplies an unqualified `id`; the registry qualifies it
 * with the plugin id and stamps `source: "builtin"`. Builtin skills are
 * read-only (operators author their own GLOBAL skills via the `ai_skill` table).
 */
export interface AiSkillExtensionPoint {
  register(skill: AiSkillDefinitionInput): void;
}

/**
 * Contribute a builtin AI skill, a reusable prompt template shown in the chat
 * skill picker.
 */
export const aiSkillExtensionPoint = createExtensionPoint<AiSkillExtensionPoint>(
  "ai.skill",
);

/**
 * Contribute a domain prompt section (see {@link AiGuidanceSection}). The
 * section is included in the chat / headless system prompt and the MCP
 * `initialize.instructions` only when the principal can use at least one of its
 * `tools`. The section id is qualified with the contributing plugin id.
 *
 * Plugin-owned prose belongs here, not in ai-backend: the plugin that owns a
 * domain knows how its tools are meant to be used together.
 */
export interface AiGuidanceExtensionPoint {
  register(section: AiGuidanceSection): void;
}

/**
 * Contribute a domain guidance section (how to use a plugin's AI tools well)
 * to the chat prompt, MCP instructions and `ai.getGuidance`.
 */
export const aiGuidanceExtensionPoint =
  createExtensionPoint<AiGuidanceExtensionPoint>("ai.guidance");

/**
 * The access-rule ids a principal holds, for a per-source gate. Pass the result to `isAccessRuleSatisfied`.
 *
 * Service principals are trusted backend-to-backend callers - the RPC
 * middleware (`autoAuthMiddleware`) skips access-rule checks for them entirely -
 * so they are treated here as holding the wildcard `*`, matching that behaviour.
 * Real users and applications carry their own `accessRules`. Centralising this
 * keeps every contributor's gate consistent (a service caller sees every source
 * or none, never a per-source split).
 */
export function principalGrantedRuleIds(
  principal: AuthUser,
): readonly string[] {
  if (principal.type === "service") return ["*"];
  return principal.accessRules ?? [];
}
