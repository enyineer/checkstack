import {
  aiCallEffect,
  extractErrorMessage,
  trimTrailingSlashes,
  toInputJsonSchema,
} from "@checkstack/common";
import {
  opaqueBearerToken,
  type AuthService,
  type AuthUser,
} from "@checkstack/backend-api";
import type { AiSkill } from "@checkstack/ai-common";
import {
  aiAccess,
  FindToolsOutputSchema } from "@checkstack/ai-common";
import {
  writeToolsLevelFromScopes,
  resolveEffectiveWriteTools,
  type McpWriteToolsPolicy,
} from "@checkstack/auth-common";
import { hashToolArgs } from "../propose-apply/args-hash";
import { ToolValidationError } from "@checkstack/ai-backend-api";
import type { ToolValidationIssue } from "@checkstack/ai-backend-api";
import type { AiToolResolver } from "../resolver";
import { principalSatisfiesRules } from "../resolver";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import type { AiToolRegistry } from "../tool-registry";
import type { ToolExecutionResult } from "../tool-executor";
import { validateToolInput } from "../tool-input";
import { shapeResultForModel } from "../tool-executor";
import type { ResolvedGuidanceSection } from "../guidance";
import { wrapUntrustedData } from "../untrusted-data";
import type { DocsIndexEntry } from "../generated/docs-index";
import {
  describeDocsResource,
  findDocsEntry,
  renderDocsMarkdown,
} from "./docs-resources";
import { buildMcpInstructions, withWorkingRulesGuide } from "./instructions";
import { handleJsonRpcBody, type McpRequest } from "./json-rpc";
import type { McpToolMutator } from "./mutator";
import { InvalidCursorError, MCP_PAGE_SIZE, paginate } from "./pagination";
import {
  describeSkillPrompt,
  renderSkillPrompt,
} from "./skill-prompts";
import {
  CALL_TOOL_NAME,
  CALL_WRITE_TOOL_NAME,
  CallToolInputSchema,
  describeGatewayTools,
  describeGetGuidanceTool,
  GET_GUIDANCE_TOOL_NAME,
  GetGuidanceInputSchema,
  resolveMcpToolset,
  type McpToolset,
} from "./meta-tools";
import { describeMcpTool, type McpToolDescriptor } from "./tool-descriptor";
import { FIND_TOOLS_TOOL_NAME } from "../tools/find-tools";
import {
  describePolicyRefusal,
  isEffectPermittedByPolicy,
} from "./write-policy";

/**
 * Runs one READ tool call over MCP through the shared executor. The
 * implementation builds a client bound to the caller's own bearer token (see
 * `createBearerToolExecutor`), so every call re-enters the live router as that
 * principal and handler authz (access rules + team scope) applies.
 */
export interface McpToolExecutor {
  execute(args: {
    tool: RegisteredAiTool;
    /** Raw tool arguments from the client (validated by the executor). */
    input: unknown;
    principal: AuthUser;
    /** The caller's opaque OAuth bearer token (forwarded verbatim). */
    bearerToken: string;
  }): Promise<ToolExecutionResult>;
}

const JSONRPC_VERSION = "2.0";
/** Protocol version we implement; echoed unless the client negotiates a known one. */
const MCP_PROTOCOL_VERSION = "2025-06-18";
/**
 * Protocol versions this server understands. When the client's `initialize`
 * `params.protocolVersion` is one of these, we echo it back (negotiation);
 * otherwise we answer with our own {@link MCP_PROTOCOL_VERSION}.
 */
const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2025-06-18", "2025-03-26"]);

/** JSON-RPC 2.0 + MCP error codes (named to avoid magic numbers). */
const RPC_PARSE_ERROR = -32_700;
const RPC_METHOD_NOT_FOUND = -32_601;
const RPC_INVALID_PARAMS = -32_602;
const RPC_UNAUTHORIZED = -32_001;
const RPC_FORBIDDEN = -32_003;
/** MCP: the requested resource does not exist. */
const RPC_RESOURCE_NOT_FOUND = -32_002;
/** Custom application error for an exceeded per-principal tool budget (§14.5). */
const RPC_RATE_LIMITED = -32_010;

/** The subset of an AuthUser the budget keys on. */
interface BudgetPrincipal {
  kind: "user" | "application";
  id: string;
}

/**
 * Per-principal tool-budget enforcer (§14.5). Resolves when the call is within
 * budget; rejects with a {@link Error} when over budget. Optional so the
 * handler stays testable without a Postgres connection.
 */
export type McpBudgetEnforcer = (
  principal: BudgetPrincipal,
) => Promise<void>;

/**
 * Records a directly-executed read tool call into the audit log (optional).
 * Mutate / destructive calls are audited by the propose/apply service.
 */
export type McpRecordExecuted = (args: {
  principal: BudgetPrincipal;
  toolName: string;
  argsHash: string;
}) => Promise<void>;

type JsonRpcId = string | number | null;

function rpcResult(id: JsonRpcId, result: unknown) {
  return { jsonrpc: JSONRPC_VERSION, id, result };
}

function rpcError(id: JsonRpcId, code: number, message: string) {
  return { jsonrpc: JSONRPC_VERSION, id, error: { code, message } };
}

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return Response.json(body, {
    status: init?.status ?? 200,
    headers: init?.headers,
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Negotiate the protocol version from the client's `initialize` params: echo a
 * version we support, otherwise answer with our own. A non-string or unknown
 * value falls back to {@link MCP_PROTOCOL_VERSION} (we never fail initialize on
 * version alone — the client adapts to what we return).
 */
function negotiateProtocolVersion(params: Record<string, unknown> | undefined): string {
  const requested = params?.protocolVersion;
  if (typeof requested === "string" && SUPPORTED_PROTOCOL_VERSIONS.has(requested)) {
    return requested;
  }
  return MCP_PROTOCOL_VERSION;
}

/**
 * `Origin` guard (Streamable-HTTP security note). A browser attaches `Origin` to
 * cross-site requests; a server-to-server MCP client omits it. We therefore
 * reject ONLY when an `Origin` is present AND its host differs from the request
 * host (a cross-site browser request to a server-to-server endpoint). A missing
 * `Origin` is allowed (the normal MCP client case). Returns true when the
 * request should be refused.
 */
function isForbiddenOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host !== new URL(req.url).host;
  } catch {
    // A malformed Origin header is treated as hostile.
    return true;
  }
}

/** Path the MCP endpoint is mounted at (`/api/ai` + `/mcp`). */
export const MCP_ENDPOINT_PATH = "/api/ai/mcp";

/**
 * RFC 9728 protected-resource metadata URL for the MCP endpoint: the
 * `/.well-known/oauth-protected-resource` document at the origin root,
 * path-suffixed with the resource path. Served by auth-backend's better-auth MCP
 * plugin through a root well-known handler.
 */
export function buildMcpResourceMetadataUrl({
  baseUrl,
}: {
  baseUrl: string;
}): string {
  return `${trimTrailingSlashes(baseUrl)}/.well-known/oauth-protected-resource${MCP_ENDPOINT_PATH}`;
}

function formatIssues({
  toolName,
  issues,
}: {
  toolName: string;
  issues: readonly ToolValidationIssue[];
}): string {
  const lines = issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join(".") : "(input)";
    return `- ${path}: ${issue.message}`;
  });
  return `Invalid arguments for ${toolName}. Fix these and call it again:\n${lines.join("\n")}`;
}

function toolError({ text }: { text: string }) {
  return { content: [{ type: "text", text }], isError: true };
}

/** Whether the principal may use AI skills (`ai.skill.read`). */
function canReadSkills({ principal }: { principal: AuthUser }): boolean {
  return principalSatisfiesRules({
    principalAccessRules:
      "accessRules" in principal ? (principal.accessRules ?? []) : [],
    requiredAccessRules: [aiAccess.skillRead.qualifiedId],
  });
}

function stringArguments({
  value,
}: {
  value: unknown;
}): Record<string, string> {
  if (!isPlainObject(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") out[key] = entry;
  }
  return out;
}

/**
 * In the compact toolset the client cannot see a found tool's descriptor, so
 * `ai_findTools` results carry each tool's `inputSchema` (the same JSON schema
 * `tools/list` would advertise) for the model to shape the gateway call.
 */
function withInputSchemas({
  output,
  registry,
}: {
  output: unknown;
  registry: AiToolRegistry;
}): unknown {
  const parsed = FindToolsOutputSchema.safeParse(output);
  if (!parsed.success) return output;
  return {
    ...parsed.data,
    tools: parsed.data.tools.map((found) => {
      const tool = registry.findTool(found.name);
      return tool
        ? { ...found, inputSchema: toInputJsonSchema(tool.input) }
        : found;
    }),
  };
}

/**
 * The write level the user chose for the connection, from the scopes of its
 * OAuth token; a token that names no level is read-only. Only a principal
 * without an OAuth token, for which no level was ever chosen, reads as `all`,
 * which the MCP handler then caps at the admin ceiling.
 */
function readConnectionWriteTools(principal: AuthUser): McpWriteToolsPolicy {
  if (principal.type !== "user" || principal.credential?.kind !== "oauth-token") return "all";
  return writeToolsLevelFromScopes(principal.credential.scopes);
}

export interface McpRequestHandlerOptions {
  registry: AiToolRegistry;
  resolver: AiToolResolver;
  /** Runs read tools. */
  executor: McpToolExecutor;
  /** Applies mutate / destructive tools (propose -> apply, transport `mcp`). */
  mutator: McpToolMutator;
  auth: AuthService;
  /**
   * The admin `writeTools` CEILING: the most any connection may change. Read
   * from shared config on every request so a change applies on every pod at
   * once. The effective level is `min(connection choice, ceiling)`. A failure
   * to read it is treated as `none` (fail closed).
   */
  getWriteToolsPolicy: () => Promise<McpWriteToolsPolicy>;
  /** Domain guidance sections relevant to the principal's tools. */
  getGuidanceSections?: (args: {
    principalTools: readonly RegisteredAiTool[];
  }) => ResolvedGuidanceSection[];
  /** Skill catalog behind `prompts/*` (chat-target skills). */
  listSkills?: () => Promise<AiSkill[]>;
  /** Docs pages behind `resources/*`. */
  docs?: readonly DocsIndexEntry[];
  /** Per-principal tool-budget enforcer (§14.5). Refuses over-budget calls. */
  enforceBudget?: McpBudgetEnforcer;
  /** Audit-record a directly-executed read tool (matrix #13). */
  recordExecuted?: McpRecordExecuted;
  /**
   * RFC 9728 protected-resource metadata URL advertised in the
   * `WWW-Authenticate` challenge of every 401, so MCP clients can discover the
   * OAuth Authorization Server (see {@link buildMcpResourceMetadataUrl}).
   */
  resourceMetadataUrl?: string;
  /** List page size; defaults to {@link MCP_PAGE_SIZE}. */
  pageSize?: number;
}

/**
 * Build the Streamable-HTTP MCP request handler (decision §9 — Streamable HTTP,
 * NOT the deprecated HTTP+SSE).
 *
 * The handler is STATELESS: no `Mcp-Session-Id` is issued or required (sessions
 * are optional in the spec), so any pod can serve any request. Every request is
 * authenticated by its bearer token, which the platform auth strategy resolves
 * to a NARROWED principal.
 *
 * Tool visibility is the resolver's (the principal only sees tools it may call
 * over transport `mcp`), further capped by the connection's write level, which
 * is `min(the level the user chose for this connection, the admin ceiling)`.
 * Read tools run through the shared executor; mutate / destructive tools apply
 * directly through the propose/apply service (the MCP client's own approval is
 * the consent) so they are audited like every other AI change. Both re-enter the
 * live router as the principal, so handler authz always re-runs.
 */
export function createMcpRequestHandler({
  registry,
  resolver,
  executor,
  mutator,
  auth,
  getWriteToolsPolicy,
  getGuidanceSections,
  listSkills,
  docs = [],
  enforceBudget,
  recordExecuted,
  resourceMetadataUrl,
  pageSize = MCP_PAGE_SIZE,
}: McpRequestHandlerOptions): (req: Request) => Promise<Response> {
  /**
   * 401 + `WWW-Authenticate` challenge (MCP authorization spec, RFC 6750 /
   * RFC 9728). Without the header a client has no standard way to find the
   * authorization server and cannot start the OAuth flow.
   */
  const unauthorized = (id: JsonRpcId): Response =>
    jsonResponse(rpcError(id, RPC_UNAUTHORIZED, "Unauthorized"), {
      status: 401,
      headers: {
        "www-authenticate": resourceMetadataUrl
          ? `Bearer resource_metadata="${resourceMetadataUrl}"`
          : "Bearer",
      },
    });

  /** The admin ceiling, read from shared config on every request (fail closed). */
  const readCeiling = async (): Promise<McpWriteToolsPolicy> => {
    try {
      return await getWriteToolsPolicy();
    } catch {
      return "none";
    }
  };

  /**
   * The write level this request may use: the level the user chose for the
   * connection (carried on the OAuth principal), capped at the admin ceiling.
   * A principal without an OAuth token has no such choice, so only the ceiling
   * applies to it. An OAuth token that names no level is read-only.
   */
  const readPolicy = async (
    principal: AuthUser,
  ): Promise<McpWriteToolsPolicy> =>
    resolveEffectiveWriteTools({
      choice: readConnectionWriteTools(principal),
      ceiling: await readCeiling(),
    });

  /**
   * Every tool the principal may call over MCP, capped by the write policy. A
   * mutate / destructive tool without a `dryRun` cannot go through propose/apply,
   * so it is not offered (every listed tool is callable).
   */
  const listableTools = async ({
    principal,
    policy,
  }: {
    principal: AuthUser;
    policy: McpWriteToolsPolicy;
  }): Promise<RegisteredAiTool[]> =>
    resolver.resolveToolsAsync(principal, { transport: "mcp" }).then((tools) =>
      tools.filter(
        (tool) =>
          isEffectPermittedByPolicy({ effect: tool.effect, policy }) &&
          (tool.effect === "read" || tool.dryRun !== undefined),
      ),
    );

  const guidanceFor = ({
    principalTools,
  }: {
    principalTools: readonly RegisteredAiTool[];
  }): ResolvedGuidanceSection[] =>
    withWorkingRulesGuide({
      sections: getGuidanceSections?.({ principalTools }) ?? [],
      availableNames: new Set(principalTools.map((tool) => tool.id)),
      resolveName: (name) => registry.resolveName(name),
    });

  /**
   * The `tools/list` entries for a toolset. `full`: every listable tool.
   * `compact`: only the core tools, plus the gateway that calls the rest. Both
   * list `ai_getGuidance` when the principal has a guide to read.
   */
  const listedDescriptors = async ({
    principal,
    policy,
    toolset,
  }: {
    principal: AuthUser;
    policy: McpWriteToolsPolicy;
    toolset: McpToolset;
  }): Promise<McpToolDescriptor[]> => {
    const listable = await listableTools({ principal, policy });
    const guidance =
      guidanceFor({ principalTools: listable }).length > 0
        ? [describeGetGuidanceTool()]
        : [];
    if (toolset === "full") {
      return [...listable.map((tool) => describeMcpTool({ tool })), ...guidance];
    }
    return [
      ...listable
        .filter((tool) => tool.core)
        .map((tool) => describeMcpTool({ tool })),
      ...guidance,
      ...describeGatewayTools({
        includeWrite: listable.some((tool) => tool.effect !== "read"),
      }),
    ];
  };

  /** Chat-target skills, for a principal holding `ai.skill.read`. */
  const visibleSkills = async ({
    principal,
  }: {
    principal: AuthUser;
  }): Promise<AiSkill[]> => {
    if (!listSkills || !canReadSkills({ principal })) return [];
    const all = await listSkills();
    return all.filter((skill) => skill.targets.includes("chat"));
  };

  const paginated = <T>({
    items,
    getKey,
    params,
  }: {
    items: readonly T[];
    getKey: (item: T) => string;
    params: Record<string, unknown> | undefined;
  }) => paginate({ items, getKey, cursor: params?.cursor, pageSize });

  /** `ai_getGuidance`: one guide, from the sections the principal may see. */
  const handleGetGuidance = async ({
    id,
    args,
    principal,
  }: {
    id: JsonRpcId;
    args: Record<string, unknown>;
    principal: AuthUser;
  }): Promise<Response> => {
    const validated = validateToolInput({
      schema: GetGuidanceInputSchema,
      input: args,
    });
    if (!validated.success) {
      return jsonResponse(
        rpcResult(
          id,
          toolError({
            text: formatIssues({
              toolName: GET_GUIDANCE_TOOL_NAME,
              issues: validated.issues,
            }),
          }),
        ),
      );
    }
    // Re-parse for the typed value (validateToolInput returns `unknown`).
    const { topic } = GetGuidanceInputSchema.parse(validated.data);
    const policy = await readPolicy(principal);
    const sections = guidanceFor({
      principalTools: await listableTools({ principal, policy }),
    });
    const section = sections.find(
      (candidate) => candidate.id === topic,
    );
    if (!section) {
      const ids = sections.map((candidate) => candidate.id).join(", ");
      return jsonResponse(
        rpcResult(
          id,
          toolError({
            text: `Unknown guide "${topic}". Available guides: ${ids || "none"}.`,
          }),
        ),
      );
    }
    return jsonResponse(
      rpcResult(id, {
        content: [
          { type: "text", text: `## ${section.title}\n${section.body}` },
        ],
        isError: false,
      }),
    );
  };

  /**
   * `ai_callTool` / `ai_callWriteTool`: unwrap the target and re-enter the
   * normal `tools/call` path for it, so every gate applies exactly as for a
   * direct call. Each gateway only calls tools of its own kind, so a client
   * that auto-approves the read gateway can never apply a change through it.
   */
  const handleGatewayCall = async ({
    id,
    gateway,
    args,
    principal,
    bearerToken,
    toolset,
  }: {
    id: JsonRpcId;
    gateway: typeof CALL_TOOL_NAME | typeof CALL_WRITE_TOOL_NAME;
    args: Record<string, unknown>;
    principal: AuthUser;
    bearerToken: string;
    toolset: McpToolset;
  }): Promise<Response> => {
    const validated = validateToolInput({
      schema: CallToolInputSchema,
      input: args,
    });
    if (!validated.success) {
      return jsonResponse(
        rpcResult(
          id,
          toolError({
            text: formatIssues({ toolName: gateway, issues: validated.issues }),
          }),
        ),
      );
    }
    // Re-parse for the typed value (validateToolInput returns `unknown`).
    const call = CallToolInputSchema.parse(validated.data);
    const target = registry.findTool(call.name);
    const targetName = target?.id ?? call.name;
    if (!target) {
      return jsonResponse(
        rpcResult(
          id,
          toolError({
            text: `Unknown tool "${call.name}". Find the right tool with ${FIND_TOOLS_TOOL_NAME} and pass its exact name.`,
          }),
        ),
      );
    }
    const isRead = target.effect === "read";
    if (gateway === CALL_TOOL_NAME && !isRead) {
      return jsonResponse(
        rpcResult(
          id,
          toolError({
            text: `"${targetName}" changes data. Call it through ${CALL_WRITE_TOOL_NAME}.`,
          }),
        ),
      );
    }
    if (gateway === CALL_WRITE_TOOL_NAME && isRead) {
      return jsonResponse(
        rpcResult(
          id,
          toolError({
            text: `"${targetName}" only reads data. Call it through ${CALL_TOOL_NAME}.`,
          }),
        ),
      );
    }
    return handleToolsCall({
      id,
      params: { name: targetName, arguments: call.arguments },
      principal,
      bearerToken,
      toolset,
    });
  };

  const handleToolsCall = async ({
    id,
    params,
    principal,
    bearerToken,
    toolset,
  }: {
    id: JsonRpcId;
    params: Record<string, unknown> | undefined;
    principal: AuthUser;
    bearerToken: string;
    toolset: McpToolset;
  }): Promise<Response> => {
    const name = params?.name;
    if (typeof name !== "string") {
      return jsonResponse(
        rpcError(id, RPC_INVALID_PARAMS, "Invalid params: missing tool name"),
      );
    }
    // MCP-only meta tools, answered by the server itself (see meta-tools.ts).
    const metaArgs = isPlainObject(params?.arguments) ? params.arguments : {};
    if (name === GET_GUIDANCE_TOOL_NAME) {
      return handleGetGuidance({ id, args: metaArgs, principal });
    }
    if (name === CALL_TOOL_NAME || name === CALL_WRITE_TOOL_NAME) {
      return handleGatewayCall({
        id,
        gateway: name,
        args: metaArgs,
        principal,
        bearerToken,
        toolset,
      });
    }
    const tool = registry.findTool(name);
    if (!tool) {
      return jsonResponse(
        rpcError(id, RPC_INVALID_PARAMS, `Unknown tool: ${name}`),
      );
    }
    // Resolver gate: the model can only call a tool the principal may see on
    // this transport. (Handler-side authz is the authority and re-runs below;
    // this gate refuses a misbehaving model server-side BEFORE re-entry.)
    if (!(await resolver.isAllowedAsync({ principal, tool, transport: "mcp" }))) {
      return jsonResponse(rpcError(id, RPC_FORBIDDEN, `Forbidden: ${name}`), {
        status: 403,
      });
    }
    // Admin cap on writes.
    const policy = await readPolicy(principal);
    if (!isEffectPermittedByPolicy({ effect: tool.effect, policy })) {
      return jsonResponse(
        rpcError(
          id,
          RPC_FORBIDDEN,
          describePolicyRefusal({ toolName: name, effect: tool.effect, policy }),
        ),
        { status: 403 },
      );
    }
    if (tool.effect !== "read" && !tool.dryRun) {
      return jsonResponse(
        rpcError(
          id,
          RPC_FORBIDDEN,
          `Tool "${name}" changes data but cannot be applied over MCP.`,
        ),
        { status: 403 },
      );
    }
    const args = isPlainObject(params?.arguments) ? params.arguments : {};

    // Per-principal tool budget (§14.5): enforced BEFORE the call so an
    // over-budget caller is refused. Shared-Postgres counter — cross-pod
    // correct. The principal kind is "user" | "application" (services never
    // reach here: they have no access rules and the resolver gate refused).
    const budgetPrincipal: BudgetPrincipal | undefined =
      principal.type === "user" || principal.type === "application"
        ? { kind: principal.type, id: principal.id }
        : undefined;
    if (enforceBudget && budgetPrincipal) {
      try {
        await enforceBudget(budgetPrincipal);
      } catch (error) {
        return jsonResponse(
          rpcError(id, RPC_RATE_LIMITED, extractErrorMessage(error)),
          { status: 429 },
        );
      }
    }

    try {
      if (tool.effect === "read") {
        const { modelOutput } = await executor.execute({
          tool,
          input: args,
          principal,
          bearerToken,
        });
        // Audit-record the directly-executed read tool (matrix #13). The args
        // hash is recorded, never the raw args. Best-effort: an audit failure
        // must not fail the tool call.
        if (recordExecuted && budgetPrincipal) {
          await recordExecuted({
            principal: budgetPrincipal,
            toolName: name,
            argsHash: hashToolArgs(args),
          }).catch(() => {});
        }
        return jsonResponse(
          rpcResult(id, {
            content: [
              {
                type: "text",
                text: wrapUntrustedData({
                  source: name,
                  data:
                    toolset === "compact" && name === FIND_TOOLS_TOOL_NAME
                      ? withInputSchemas({ output: modelOutput, registry })
                      : modelOutput,
                }),
              },
            ],
            isError: false,
          }),
        );
      }

      // mutate / destructive: validate first so the model gets the zod issues
      // back as feedback, then apply through the propose/apply service.
      const validated = validateToolInput({ schema: tool.input, input: args });
      if (!validated.success) {
        return jsonResponse(
          rpcResult(
            id,
            toolError({
              text: formatIssues({ toolName: name, issues: validated.issues }),
            }),
          ),
        );
      }
      // The write level is about the call, not only the tool: some inputs of a
      // non-destructive tool are handled like a destructive one.
      const callEffect = aiCallEffect({ tool, input: validated.data });
      if (!isEffectPermittedByPolicy({ effect: callEffect, policy })) {
        return jsonResponse(
          rpcError(
            id,
            RPC_FORBIDDEN,
            describePolicyRefusal({ toolName: name, effect: callEffect, policy }),
          ),
          { status: 403 },
        );
      }
      const applied = await mutator.apply({
        tool,
        input: validated.data,
        principal,
        bearerToken,
      });
      // The same secret-safe projection and clamp as a read result: a write can
      // return one-time secrets the model must never see.
      const clamped = shapeResultForModel({ tool, output: applied.result });
      return jsonResponse(
        rpcResult(id, {
          content: [
            {
              type: "text",
              text:
                `${applied.summary}\n` +
                wrapUntrustedData({ source: name, data: clamped }),
            },
          ],
          isError: false,
        }),
      );
    } catch (error) {
      // Surfaced as an MCP tool error (not a transport error), per spec. A
      // validation failure lists the zod issues so the model can self-correct.
      if (error instanceof ToolValidationError) {
        return jsonResponse(
          rpcResult(
            id,
            toolError({
              text: formatIssues({ toolName: name, issues: error.issues }),
            }),
          ),
        );
      }
      return jsonResponse(
        rpcResult(id, toolError({ text: extractErrorMessage(error) })),
      );
    }
  };

  return handleMcpRequest;

  async function handleMcpRequest(req: Request): Promise<Response> {
    if (req.method !== "POST") {
      // No server-initiated SSE stream: clients use POST request/response.
      return new Response(null, { status: 405 });
    }
    // ORIGIN GUARD (Streamable-HTTP security note): refuse a cross-site browser
    // request before doing any work. A normal server-to-server MCP client omits
    // `Origin`, so this never affects them.
    if (isForbiddenOrigin(req)) {
      return jsonResponse(rpcError(null, RPC_FORBIDDEN, "Forbidden origin"), {
        status: 403,
      });
    }

    const bearerToken = opaqueBearerToken(req);
    const toolset = resolveMcpToolset({ url: req.url });
    const principal: AuthUser | undefined = await auth.authenticate(req);

    // Every MCP request needs a token: the client must authorize first, and
    // nothing is answered for an anonymous caller. Its body is not even read,
    // so the answer names no request id.
    if (!principal) return unauthorized(null);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonResponse(rpcError(null, RPC_PARSE_ERROR, "Parse error"), {
        status: 400,
      });
    }

    return handleJsonRpcBody({
      body,
      protocolVersion: req.headers.get("mcp-protocol-version"),
      handle: (payload) =>
        handleRequest({ payload, req, principal, bearerToken, toolset }),
    });
  };

  /** One JSON-RPC request (it has an id; notifications never reach this). */
  async function handleRequest({
    payload,
    req,
    principal,
    bearerToken,
    toolset,
  }: {
    payload: McpRequest;
    req: Request;
    principal: AuthUser;
    bearerToken: ReturnType<typeof opaqueBearerToken>;
    toolset: McpToolset;
  }): Promise<Response> {
    const id = payload.id;
    const params = payload.params;

    switch (payload.method) {
      case "initialize": {
        const policy = await readPolicy(principal);
        const principalTools = await listableTools({ principal, policy });
        const instructions = buildMcpInstructions({
          availableNames: new Set(principalTools.map((tool) => tool.id)),
          guidanceSections: guidanceFor({ principalTools }),
          resolveName: (name) => registry.resolveName(name),
          writeTools: policy,
          toolset,
        });
        return jsonResponse(
          rpcResult(id, {
            // Negotiated: echo the client's requested version when we support
            // it, else fall back to ours.
            protocolVersion: negotiateProtocolVersion(params),
            capabilities: {
              tools: { listChanged: false },
              prompts: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
            },
            serverInfo: { name: "checkstack", version: "1.0.0" },
            instructions,
          }),
        );
      }

      case "ping": {
        return jsonResponse(rpcResult(id, {}));
      }

      case "tools/list": {
        const policy = await readPolicy(principal);
        try {
          const { page, nextCursor } = paginated({
            items: await listedDescriptors({ principal, policy, toolset }),
            getKey: (descriptor) => descriptor.name,
            params,
          });
          return jsonResponse(
            rpcResult(id, {
              tools: page,
              ...(nextCursor ? { nextCursor } : {}),
            }),
          );
        } catch (error) {
          if (error instanceof InvalidCursorError) {
            return jsonResponse(
              rpcError(id, RPC_INVALID_PARAMS, "Invalid cursor"),
            );
          }
          throw error;
        }
      }

      case "tools/call": {
        if (!bearerToken) return unauthorized(id);
        return handleToolsCall({
          id,
          params,
          principal,
          bearerToken,
          toolset,
        });
      }

      case "prompts/list": {
        const skills = await visibleSkills({ principal });
        try {
          const { page, nextCursor } = paginated({
            items: skills,
            getKey: (skill) => skill.id,
            params,
          });
          return jsonResponse(
            rpcResult(id, {
              prompts: page.map((skill) => describeSkillPrompt({ skill })),
              ...(nextCursor ? { nextCursor } : {}),
            }),
          );
        } catch (error) {
          if (error instanceof InvalidCursorError) {
            return jsonResponse(
              rpcError(id, RPC_INVALID_PARAMS, "Invalid cursor"),
            );
          }
          throw error;
        }
      }

      case "prompts/get": {
        const name = params?.name;
        if (typeof name !== "string") {
          return jsonResponse(
            rpcError(id, RPC_INVALID_PARAMS, "Invalid params: missing prompt name"),
          );
        }
        const visible = await visibleSkills({ principal });
        const skill = visible.find((candidate) => candidate.id === name);
        if (!skill) {
          return jsonResponse(
            rpcError(id, RPC_INVALID_PARAMS, `Unknown prompt: ${name}`),
          );
        }
        const rendered = renderSkillPrompt({
          skill,
          args: stringArguments({ value: params?.arguments }),
        });
        if (rendered.missing.length > 0) {
          return jsonResponse(
            rpcError(
              id,
              RPC_INVALID_PARAMS,
              `Missing required arguments: ${rendered.missing.join(", ")}`,
            ),
          );
        }
        return jsonResponse(
          rpcResult(id, {
            description: skill.description,
            messages: [
              { role: "user", content: { type: "text", text: rendered.text } },
            ],
          }),
        );
      }

      case "resources/list": {
        try {
          const { page, nextCursor } = paginated({
            items: docs,
            getKey: (entry) => entry.slug,
            params,
          });
          return jsonResponse(
            rpcResult(id, {
              resources: page.map((entry) => describeDocsResource({ entry })),
              ...(nextCursor ? { nextCursor } : {}),
            }),
          );
        } catch (error) {
          if (error instanceof InvalidCursorError) {
            return jsonResponse(
              rpcError(id, RPC_INVALID_PARAMS, "Invalid cursor"),
            );
          }
          throw error;
        }
      }

      case "resources/read": {
        const uri = params?.uri;
        if (typeof uri !== "string") {
          return jsonResponse(
            rpcError(id, RPC_INVALID_PARAMS, "Invalid params: missing uri"),
          );
        }
        const entry = findDocsEntry({ docs, uri });
        if (!entry) {
          return jsonResponse(
            rpcError(id, RPC_RESOURCE_NOT_FOUND, `Resource not found: ${uri}`),
          );
        }
        return jsonResponse(
          rpcResult(id, {
            contents: [
              {
                uri,
                mimeType: "text/markdown",
                text: renderDocsMarkdown({ entry }),
              },
            ],
          }),
        );
      }

      default: {
        return jsonResponse(
          rpcError(id, RPC_METHOD_NOT_FOUND, `Method not found: ${payload.method}`),
        );
      }
    }
  };
}
