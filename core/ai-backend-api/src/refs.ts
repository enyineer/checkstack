import { pluginMetadata } from "@checkstack/ai-common";
import {
  createServiceRef,
  type AuthUser,
  type RpcClient,
} from "@checkstack/backend-api";
import type { AiSkill, AiSkillTarget } from "@checkstack/ai-common";
import type { z } from "zod";
import type { ScriptContextDefinition } from "./script-context";

/** One tool invocation outcome, surfaced in the action's artifact for audit. */
export interface AgentTaskToolCall {
  tool: string;
  ok: boolean;
}

export interface AgentTaskInput {
  /**
   * The principal the task runs as (the automation's `runAs` service account,
   * already enriched). The runner resolves the allowed tools from it and
   * executes them through `rpcClient`, which must be bound to the SAME
   * identity, so authorization is enforced exactly as that bounded principal.
   */
  principal: AuthUser;
  /** RPC client bound to that same service account (the run's `context.rpcClient`). */
  rpcClient: RpcClient;
  /** Integration connection id for the OpenAI-compatible model. */
  connectionId: string;
  /** Optional model override (validated against the connection's allowlist). */
  model?: string;
  /** Optional system-prompt override. */
  systemPrompt?: string;
  /**
   * The task prompt. Any run context appended after the automation's
   * `--- Automation context ---` marker is treated as UNTRUSTED data and moved
   * into a delimited data block.
   */
  prompt: string;
  /**
   * Optional run context (trigger payload, upstream artifacts, ...) supplied
   * separately from the task. Always rendered as an untrusted data block that
   * the model is told never to take instructions from.
   */
  untrustedContext?: unknown;
  /**
   * When provided, after the tool loop the runner runs a structured-output
   * pass to fill this schema - the action's typed artifact.
   */
  outputSchema?: z.ZodType;
  /** Max agent steps (tool-call rounds). Defaults to 8. */
  maxSteps?: number;
}

export interface AgentTaskResult {
  /** The model's free-text result of the loop. */
  text: string;
  /** The structured object, present iff `outputSchema` was provided. */
  object?: unknown;
  /** Per-tool-call outcomes. */
  toolCalls: AgentTaskToolCall[];
}

export type AiAgentRunner = (input: AgentTaskInput) => Promise<AgentTaskResult>;

/** Service ref so `automation-backend` can resolve the runner at action time. */
export const aiAgentRunnerRef =
  createServiceRef<AiAgentRunner>({ plugin: pluginMetadata, id: "agentRunner" });

/**
 * What a model connection is, without its credentials: the same lookup a run
 * makes, so a dry run accepts exactly the connections a run can use.
 */
export interface AiModelConnections {
  /** Undefined when no AI connection has this id. */
  describe(args: { connectionId: string }): Promise<{ name: string } | undefined>;
}

export const aiModelConnectionsRef = createServiceRef<AiModelConnections>({
  plugin: pluginMetadata,
  id: "modelConnections",
});

/**
 * Merges the two skill sources - builtin (code) + user (DB) - into one
 * catalog, and resolves a single skill by id.
 */
export interface AiSkillResolver {
  /** All skills (builtin + user), optionally filtered to a target surface. */
  list(target?: AiSkillTarget): Promise<AiSkill[]>;
  /** Resolve one skill by id (builtin or user), or undefined. */
  resolve(id: string): Promise<AiSkill | undefined>;
}

/**
 * Service ref so another plugin (e.g. automation-backend's `ai_analyze` action
 * and its `aiSkillOptions` resolver) can read the merged skill catalog
 * without importing ai-backend internals.
 */
export const aiSkillResolverRef =
  createServiceRef<AiSkillResolver>({ plugin: pluginMetadata, id: "skillResolver" });

/** Read access to the contributed script contexts. */
export interface AiScriptContextCatalog {
  /** Every contributed context. */
  list(): ScriptContextDefinition[];
  /** One contributed context by id. */
  get(args: { id: string }): ScriptContextDefinition | undefined;
}

/**
 * Service ref for the contributed script contexts (health-check script and
 * shell, automation script and shell, and any third party's).
 */
export const aiScriptContextCatalogRef =
  createServiceRef<AiScriptContextCatalog>({ plugin: pluginMetadata, id: "scriptContextCatalog" });
