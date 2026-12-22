import { createOwnedRegistry } from "@checkstack/backend-api";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import { toProviderToolName } from "./tool-name";
import {
  mintToolName,
  resolveAiToolPlaceholders,
  type ToolName,
} from "@checkstack/common";

/** A `{{tool:...}}` reference in a description that no registered tool answers to. */
export interface UnresolvedToolPlaceholder {
  /** Provider-safe name of the tool whose description holds the reference. */
  toolName: string;
  /** The reference as written, e.g. `incident.list`. */
  reference: string;
}

/**
 * Registry for AI tools - the spine of the AI platform. Hand-authored tools come
 * in through `aiToolExtensionPoint`; every procedure whose contract declares
 * `ai` exposure is projected into the registry from the live contract map (see
 * `contract-tools.ts`). All transports (chat, MCP, headless agent) resolve tools
 * from this one registry, so no capability is implemented twice.
 *
 * Tool names are already fully qualified (`<plugin>.<tool>`) by the time they
 * reach `register`. `register` maps the name to its provider-safe form (see
 * {@link toProviderToolName}) and uses that as the canonical key, so every
 * consumer (serializer, chat SDK tools, MCP `tools/list`, and the tool-call
 * resolution path) sees and resolves the same provider-safe name. A name with an
 * illegal character (beyond the "." separator) is rejected here rather than
 * rewritten.
 */
export interface AiToolRegistry {
  /**
   * Register a tool. `aliases` are extra dotted names that
   * {@link AiToolRegistry.resolveName} maps to this tool (for example the
   * default `<plugin>.<procedureKey>` of a projected tool that overrides its
   * name).
   */
  register(
    tool: RegisteredAiTool,
    options?: {
      aliases?: string[];
      /**
       * The contributing plugin: its tools leave the registry when it is
       * uninstalled. Defaults to the AI platform's own `ai` plugin.
       */
      owner?: { pluginId: string };
    },
  ): void;
  /**
   * Point an extra dotted name at an already-registered tool. A no-op when the
   * name already resolves (a real tool or alias always wins) or the target is
   * unknown. Returns whether the alias was added.
   */
  addAlias(args: { alias: string; target: string }): boolean;
  /** Drop one alias added by {@link AiToolRegistry.addAlias} or `register`. */
  removeAlias(alias: string): void;
  /** Every alias and the canonical tool name it points at (for the surface guard). */
  listAliases(): ReadonlyMap<string, string>;
  /** Remove a tool (by provider-safe name). Returns whether it existed. */
  unregister(name: ToolName): boolean;
  getTools(): RegisteredAiTool[];
  getTool(name: ToolName): RegisteredAiTool | undefined;
  /**
   * Look a tool up by ANY spelling (`incident.list`, `incident_list`, an
   * alias): the entry point for a name that came from outside (a model, an MCP
   * client, a stored proposal), which is not yet a {@link ToolName}.
   */
  findTool(name: string): RegisteredAiTool | undefined;
  hasTool(name: ToolName): boolean;
  /**
   * Map any spelling of a tool name (`incident.list`, `incident_list`, or a
   * registered alias) to the canonical provider-safe registry name.
   */
  resolveName(name: string): ToolName | undefined;
  /**
   * Resolve `{{tool:...}}` placeholders in every tool description, from the
   * description each tool was REGISTERED with, so it is safe to call again after
   * tools are added or removed. Returns the references that resolve to nothing.
   */
  finalizeDescriptions(): UnresolvedToolPlaceholder[];
}

/** The owner of a tool registered without one (the AI platform's own tools). */
const PLATFORM_OWNER = { pluginId: "ai" } as const;

export function createAiToolRegistry(): AiToolRegistry {
  // The key is the provider-safe tool name, stored as given ("global" mode):
  // tool names are persisted in memories, skills and conversations and a
  // contract author may name a projected tool outside its plugin (the triage
  // `getIssues` tool is `system.issues`). Hand-authored tools are verified
  // against the contributing plugin by the extension point
  // (`createRegistryExtensionPoints`); a duplicate name always throws, naming
  // both plugins.
  const store = createOwnedRegistry<RegisteredAiTool>({
    name: "ai.tool",
    idMode: "global", notNamespaced: "tool names are checked against the plugin by the extension point",
    idOf: (tool) => tool.name,
    onRemoved: (entry) => {
      const name = mintToolName(entry.id);
      rawDescriptions.delete(name);
      for (const [alias, target] of aliases) {
        if (target === name) aliases.delete(alias);
      }
    },
  });
  /** The description as registered (with placeholders), by canonical name. */
  const rawDescriptions = new Map<ToolName, string>();
  const aliases = new Map<string, ToolName>();

  const resolveName = (name: string): ToolName | undefined => {
    // A real tool name always outranks an alias: a procedure's default
    // `<plugin>.<key>` spelling must never hijack the tool an author explicitly
    // named that (e.g. `logstream.listStreams` is the picker tool even though
    // the `listStreams` procedure carries another name).
    const normalized = mintToolName(name.replaceAll(".", "_"));
    if (store.has(normalized)) return normalized;
    const aliased = aliases.get(name);
    return aliased !== undefined && store.has(aliased) ? aliased : undefined;
  };

  return {
    register(tool: RegisteredAiTool, options): void {
      // Map to the provider-safe name (e.g. `incident.list` -> `incident_list`)
      // and key the registry on it, so the name sent to the model and the name
      // it echoes back both match this entry. Throws on an illegal name.
      const name = toProviderToolName(tool.name);
      store.register({
        owner: options?.owner ?? PLATFORM_OWNER,
        definition: name === tool.name ? tool : { ...tool, name },
      });
      rawDescriptions.set(name, tool.description);
      for (const alias of options?.aliases ?? []) {
        aliases.set(alias, name);
      }
    },

    addAlias({ alias, target }): boolean {
      const canonical = resolveName(target);
      if (canonical === undefined || resolveName(alias) !== undefined) {
        return false;
      }
      aliases.set(alias, canonical);
      return true;
    },

    removeAlias(alias: string): void {
      aliases.delete(alias);
    },

    listAliases(): ReadonlyMap<string, string> {
      return new Map(aliases);
    },

    unregister(name: ToolName): boolean {
      return store.unregister({ id: name });
    },

    getTools(): RegisteredAiTool[] {
      return store.list();
    },

    getTool(name: ToolName): RegisteredAiTool | undefined {
      return store.get(name);
    },

    findTool(name: string): RegisteredAiTool | undefined {
      const resolved = resolveName(name);
      return resolved === undefined ? undefined : store.get(resolved);
    },

    hasTool(name: ToolName): boolean {
      return store.has(name);
    },

    resolveName,

    finalizeDescriptions(): UnresolvedToolPlaceholder[] {
      const unresolved: UnresolvedToolPlaceholder[] = [];
      for (const entry of store.entries()) {
        const name = mintToolName(entry.id);
        const tool = entry.definition;
        const raw = rawDescriptions.get(name) ?? tool.description;
        const resolved = resolveAiToolPlaceholders({
          text: raw,
          resolve: resolveName,
        });
        for (const reference of resolved.unresolved) {
          unresolved.push({ toolName: name, reference });
        }
        if (resolved.text !== tool.description) {
          // The entry is the registry's live record: swap in the resolved copy.
          entry.definition = { ...tool, description: resolved.text };
        }
      }
      return unresolved;
    },
  };
}
