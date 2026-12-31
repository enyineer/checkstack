import {
  createUserScopedRpcClient,
  type AuthUser,
  type RpcClient,
} from "@checkstack/backend-api";
import { aiToolCallsCounter } from "./usage-counter";
import type { AiTransport } from "@checkstack/ai-common";
import type { AiToolResolver } from "./resolver";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import { validateToolInput } from "./tool-input";
import { ToolValidationError } from "@checkstack/ai-backend-api";
import { maskedValueIssues } from "./redact-input";
import { clampToolResult } from "./chat/result-clamp.logic";

/**
 * The ONE transport-agnostic tool executor.
 *
 * Chat (reads, propose/apply, auto-apply), the headless agent runner and the MCP
 * handler all run tools through {@link executeTool}. A contract-projected tool's
 * own `execute` invokes `<pluginId>.<procedureKey>` through the client it is
 * given and a hand-authored tool runs its own `execute` with the same client, so
 * there is no per-transport routing table and no second authorization path.
 *
 * Authorization is always the CALLER'S: the `rpcClient` MUST be bound to the
 * principal (see {@link createPrincipalRpcClients} for the cookie/bearer cases;
 * the headless runner passes the automation's own principal-bound client). The
 * trusted service client must never be passed here - it would skip the user's
 * handler-side authz (access rules and team scoping).
 */

export type ToolExecutionErrorCode =
  | "forbidden"
  | "service_principal"
  | "transport_not_allowed";

/** A refusal raised before the tool runs. */
export class ToolExecutionError extends Error {
  constructor(
    public readonly code: ToolExecutionErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ToolExecutionError";
  }
}

export interface ExecuteToolArgs {
  tool: RegisteredAiTool;
  input: unknown;
  principal: AuthUser;
  /** The transport driving the call; the tool's `transports` restriction applies. */
  transport: AiTransport;
  /** USER-SCOPED client bound to `principal`. Never the trusted service client. */
  rpcClient: RpcClient;
  resolver: AiToolResolver;
  /**
   * Validate `input` against the tool's zod schema (with the model-boundary date
   * handling) before running. Defaults to true. The chat and headless loops pass
   * false because the AI SDK already validated the arguments.
   */
  validateInput?: boolean;
  /** Per-read result clamp budget in characters (see `toolResultCharBudget`). */
  resultCharBudget?: number;
}

export interface ToolExecutionResult {
  /** The tool's full output, exactly as it ran (audit, `structuredContent`). */
  output: unknown;
  /**
   * What belongs in a model's context: the tool's `projectResult` applied, then
   * clamped. This holds for EVERY effect: a write result can carry one-time
   * secrets (a created token) that `projectResult` redacts, so the model never
   * sees the raw value. UI and audit keep `output`.
   */
  modelOutput: unknown;
}

/**
 * Shape a tool result for a model's context: the tool's own `projectResult`
 * (lean, secret-safe view), then the size clamp. The one function every path
 * that shows a result to a model goes through (read results, auto-applied and
 * headless writes, the MCP mutator), so a write result is as safe as a read.
 */
export function shapeResultForModel({
  tool,
  output,
  resultCharBudget,
}: {
  tool: Pick<RegisteredAiTool, "projectResult">;
  output: unknown;
  resultCharBudget?: number;
}): unknown {
  const projected = tool.projectResult ? tool.projectResult(output) : output;
  return clampToolResult({ result: projected, maxChars: resultCharBudget })
    .value;
}

/** Refuse a write that would store the mask of a secret instead of the secret. */
export function assertNoMaskedValues({
  tool,
  input,
}: {
  tool: Pick<RegisteredAiTool, "id">;
  input: unknown;
}): void {
  const issues = maskedValueIssues(input);
  if (issues.length === 0) return;
  throw new ToolValidationError({
    message: `Invalid arguments for ${tool.id}.`,
    issues,
  });
}

/**
 * Run one tool call as `principal`. Refuses (throws {@link ToolExecutionError})
 * a service principal, a tool not offered on `transport`, and a tool the
 * principal's access rules do not satisfy; throws {@link ToolValidationError}
 * when validation is requested and the input is invalid. Anything the tool or
 * the live router throws propagates unchanged.
 *
 * This does NOT decide whether a mutate/destructive tool may run without a
 * human: that is each transport's policy (chat proposes, MCP/automation apply
 * directly under the principal's own rules and the audit log).
 */
export async function executeTool({
  tool,
  input,
  principal,
  transport,
  rpcClient,
  resolver,
  validateInput = true,
  resultCharBudget,
}: ExecuteToolArgs): Promise<ToolExecutionResult> {
  if (principal.type === "service") {
    throw new ToolExecutionError(
      "service_principal",
      "Service principals cannot drive AI tools.",
    );
  }
  if (tool.transports && !tool.transports.includes(transport)) {
    throw new ToolExecutionError(
      "transport_not_allowed",
      `Tool "${tool.id}" is not available over ${transport}.`,
    );
  }
  if (!(await resolver.isAllowedAsync({ principal, tool, transport }))) {
    throw new ToolExecutionError("forbidden", `Forbidden: ${tool.id}`);
  }

  let validInput = input;
  if (validateInput) {
    const validated = validateToolInput({ schema: tool.input, input });
    if (!validated.success) {
      throw new ToolValidationError({
        message: `Invalid arguments for ${tool.id}.`,
        issues: validated.issues,
      });
    }
    validInput = validated.data;
  }
  if (tool.effect !== "read") assertNoMaskedValues({ tool, input: validInput });

  // Opt-in usage reporting: the tool NAME only (a closed vocabulary), never
  // the arguments or the result.
  aiToolCallsCounter.current?.increment({ label: tool.id });
  // Chat and MCP propose first, which runs the dry run. An unattended run has
  // no proposal, so the same checks run here and reject the call with their
  // issues before anything is written.
  if (transport === "automation" && tool.effect !== "read" && tool.dryRun) {
    await tool.dryRun({ input: validInput, principal, rpcClient, transport });
  }
  const output = await tool.execute({
    input: validInput,
    principal,
    rpcClient,
    transport,
  });
  return {
    output,
    modelOutput: shapeResultForModel({ tool, output, resultCharBudget }),
  };
}

/**
 * Executor for requests authenticated by an opaque OAuth bearer token (MCP):
 * builds a client from that token so the call re-enters the live router as the
 * token's own (scope-narrowed) principal, then runs the tool through
 * {@link executeTool} on the `mcp` transport. Arguments arrive as raw JSON, so
 * they are validated against the tool's schema.
 */
export function createBearerToolExecutor({
  resolver,
  internalUrl,
}: {
  resolver: AiToolResolver;
  internalUrl: string;
}): {
  execute(args: {
    tool: RegisteredAiTool;
    input: unknown;
    principal: AuthUser;
    bearerToken: string;
    resultCharBudget?: number;
  }): Promise<ToolExecutionResult>;
} {
  const clients = createPrincipalRpcClients({ internalUrl });
  return {
    execute: ({ tool, input, principal, bearerToken, resultCharBudget }) =>
      executeTool({
        tool,
        input,
        principal,
        transport: "mcp",
        rpcClient: clients.forBearer(bearerToken),
        resolver,
        validateInput: true,
        resultCharBudget,
      }),
  };
}

/**
 * Builds user-scoped RPC clients that re-enter this backend's live router
 * (`${internalUrl}/api`) as the originating caller.
 */
export interface PrincipalRpcClients {
  /** Forward the caller's own cookie and/or bearer (chat requests). */
  forHeaders(forwardHeaders: Record<string, string>): RpcClient;
  /** Forward the caller's opaque OAuth bearer token (MCP requests). */
  forBearer(bearerToken: string): RpcClient;
}

export function createPrincipalRpcClients({
  internalUrl,
}: {
  /** Loopback base URL of this backend (e.g. INTERNAL_URL). */
  internalUrl: string;
}): PrincipalRpcClients {
  return {
    forHeaders: (forwardHeaders) =>
      createUserScopedRpcClient({ internalUrl, forwardHeaders }),
    forBearer: (bearerToken) =>
      createUserScopedRpcClient({
        internalUrl,
        forwardHeaders: { authorization: `Bearer ${bearerToken}` },
      }),
  };
}
