import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import type { AiTool } from "@checkstack/ai-common";
import { toProviderToolName } from "./tool-name";
import {
  mintToolName,
  resolveAiToolPlaceholders,
  type ToolName,
} from "@checkstack/common";

/**
 * A tool whose executors run with a Checkstack {@link AuthUser} principal and
 * receive a USER-SCOPED {@link RpcClient} (bound to the originating user) for any
 * plugin call - so handler-side authz + per-resource/team scoping always apply.
 */
export type RegisteredAiTool<TInput = unknown, TOutput = unknown> = AiTool<
  TInput,
  TOutput,
  AuthUser,
  RpcClient
>;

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
  register(tool: RegisteredAiTool, options?: { aliases?: string[] }): void;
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

export function createAiToolRegistry(): AiToolRegistry {
  const tools = new Map<ToolName, RegisteredAiTool>();
  /** The description as registered (with placeholders), by canonical name. */
  const rawDescriptions = new Map<ToolName, string>();
  const aliases = new Map<string, ToolName>();

  const resolveName = (name: string): ToolName | undefined => {
    // A real tool name always outranks an alias: a procedure's default
    // `<plugin>.<key>` spelling must never hijack the tool an author explicitly
    // named that (e.g. `logstream.listStreams` is the picker tool even though
    // the `listStreams` procedure carries another name).
    const normalized = mintToolName(name.replaceAll(".", "_"));
    if (tools.has(normalized)) return normalized;
    const aliased = aliases.get(name);
    return aliased !== undefined && tools.has(aliased) ? aliased : undefined;
  };

  return {
    register(tool: RegisteredAiTool, options): void {
      // Map to the provider-safe name (e.g. `incident.list` -> `incident_list`)
      // and key the registry on it, so the name sent to the model and the name
      // it echoes back both match this entry. Throws on an illegal name.
      const name = toProviderToolName(tool.name);
      if (tools.has(name)) {
        throw new Error(
          `AI tool ${name} already registered - likely a duplicate registration.`,
        );
      }
      tools.set(name, name === tool.name ? tool : { ...tool, name });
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
      const existed = tools.delete(name);
      rawDescriptions.delete(name);
      for (const [alias, target] of aliases) {
        if (target === name) aliases.delete(alias);
      }
      return existed;
    },

    getTools(): RegisteredAiTool[] {
      return [...tools.values()];
    },

    getTool(name: ToolName): RegisteredAiTool | undefined {
      return tools.get(name);
    },

    findTool(name: string): RegisteredAiTool | undefined {
      const resolved = resolveName(name);
      return resolved === undefined ? undefined : tools.get(resolved);
    },

    hasTool(name: ToolName): boolean {
      return tools.has(name);
    },

    resolveName,

    finalizeDescriptions(): UnresolvedToolPlaceholder[] {
      const unresolved: UnresolvedToolPlaceholder[] = [];
      for (const [name, tool] of tools) {
        const raw = rawDescriptions.get(name) ?? tool.description;
        const resolved = resolveAiToolPlaceholders({
          text: raw,
          resolve: resolveName,
        });
        for (const reference of resolved.unresolved) {
          unresolved.push({ toolName: name, reference });
        }
        if (resolved.text !== tool.description) {
          tools.set(name, { ...tool, description: resolved.text });
        }
      }
      return unresolved;
    },
  };
}
