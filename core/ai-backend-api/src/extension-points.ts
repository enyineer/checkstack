import { pluginMetadata } from "@checkstack/ai-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type { AiSkillDefinitionInput } from "@checkstack/ai-common";
import type { RegisteredAiTool } from "./tool";
import type { AiGuidanceSection } from "./guidance";
import type { ScriptContextDefinition } from "./script-context";
import type { AiSystemScopeExtensionPoint } from "./system-scope";

/** What a plugin contributes: the tool, and the ids it was published under. */
export type AiToolContribution<TInput = unknown, TOutput = unknown> =
  RegisteredAiTool<TInput, TOutput> & {
    /**
     * Extra full ids that keep resolving to this tool, for example its id
     * before a rename (tool ids are persisted in memories, skills and
     * conversations).
     */
    aliases?: readonly string[];
  };

/**
 * Hand-authored tools.
 *
 * Plugins register coarser/curated tools (e.g. `automation.propose`) here when
 * the model needs a different surface than raw CRUD. A tool id is
 * local; the host qualifies it with the registering plugin id. Everything else a user can do is exposed
 * automatically from the procedure's contract `ai` metadata; there is no
 * per-plugin projection call.
 */
export interface AiToolExtensionPoint {
  register<TInput, TOutput>(tool: AiToolContribution<TInput, TOutput>): void;
}

/**
 * Register a hand-authored AI tool (a curated composite beyond the tools
 * projected automatically from contract `ai` metadata).
 */
export const aiToolExtensionPoint = createExtensionPoint<AiToolExtensionPoint>({
  plugin: pluginMetadata,
  id: "tool",
  contributions: { register: { ids: "qualified" } },
  description: "Register a hand-authored AI tool (a curated composite beyond the tools projected automatically from contract `ai` metadata).",
  since: "1.0.0",
});

/**
 * Extension point for contributing builtin AI "skills" - reusable prompt
 * templates surfaced in the chat skill picker and the `ai_analyze` action
 * config. A contributor supplies a LOCAL `id`; the registry qualifies it with
 * the plugin id and stamps `source: "builtin"`. Builtin skills are read-only
 * (operators author their own GLOBAL skills via the `ai_skill` table).
 */
export interface AiSkillExtensionPoint {
  register(skill: AiSkillDefinitionInput): void;
}

/**
 * Contribute a builtin AI skill, a reusable prompt template shown in the chat
 * skill picker.
 */
export const aiSkillExtensionPoint =
createExtensionPoint<AiSkillExtensionPoint>({
    plugin: pluginMetadata,
    id: "skill",
    contributions: { register: { ids: "qualified" } },
    description: "Contribute a builtin AI skill, a reusable prompt template shown in the chat skill picker.",
    since: "1.0.0",
  });

/**
 * Contribute a domain prompt section (see {@link AiGuidanceSection}). The
 * section is included in the chat / headless system prompt and the MCP
 * `initialize.instructions` only when the principal can use at least one of its
 * `tools`. The section id is local; the host qualifies it.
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
createExtensionPoint<AiGuidanceExtensionPoint>({
    plugin: pluginMetadata,
    id: "guidance",
    contributions: { register: { ids: "qualified" } },
    description: "Contribute a domain guidance section (how to use a plugin's AI tools well) to the chat prompt, MCP instructions and `ai.getGuidance`.",
    since: "1.0.0",
  });

/**
 * Supply the access rules that gate acting on a scope kind (a catalog system),
 * and the system deletions that remove its memories, so scoped AI memories can
 * be authorized and cleaned up without ai-backend importing the catalog. Each
 * scope kind has ONE owning plugin; a second claim throws.
 */
export const aiSystemScopeExtensionPoint =
createExtensionPoint<AiSystemScopeExtensionPoint>({
    plugin: pluginMetadata,
    id: "systemScope",
    contributions: { register: "call" },
    description: "Supply the access rules that gate acting on a scope kind (a catalog system), and the system deletions that remove its memories, so scoped AI memories can be authorized and cleaned up without ai-backend importing the...",
    since: "1.0.0",
  });

/**
 * Contribute a script context: the place a script lives (a health-check
 * collector, an automation action, a third party's runner) with its SDK module,
 * helper, env table and starter. ai owns the contract; the plugin that owns the
 * runner supplies the definition, so the AI platform names no plugin's script
 * contexts.
 */
export interface AiScriptContextExtensionPoint {
  register(context: ScriptContextDefinition): void;
}

/**
 * Contribute a script context (where a script lives, with its SDK module, env table and starter) so the AI assistant can ground and test scripts for it.
 */
export const aiScriptContextExtensionPoint =
  createExtensionPoint<AiScriptContextExtensionPoint>({
    plugin: pluginMetadata,
    id: "scriptContext",
    contributions: { register: { ids: "legacy" } },
    description: "Contribute a script context (where a script lives, with its SDK module, env table and starter) so the AI assistant can ground and test scripts for it.",
    since: "1.0.0",
  });
