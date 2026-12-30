import { aiCallEffect, extractErrorMessage } from "@checkstack/common";
import type { AuthUser, EventBus, RpcClient } from "@checkstack/backend-api";
import type {
  AiChangeRow,
  AiPreviewDetail,
  AiToolEffect,
} from "@checkstack/ai-common";
import { changeRowsFor, namedProposal, previewDetailsFor } from "./preview-details";
import type { AiToolResolver } from "../resolver";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import type { AiToolRegistry } from "../tool-registry";
import { aiHooks } from "@checkstack/ai-backend-api";
import { hashToolArgs } from "./args-hash";
import type { AiToolCallStore, AuditPrincipal } from "./store";
import { coerceDateValues } from "../chat/model-schema";
import { scrubContent } from "../chat/scrub-content";
import {
  createToolInputRedactor,
  maskSecretValues,
  type ToolInputRedactor,
} from "../redact-input";
import { assertNoMaskedValues, executeTool } from "../tool-executor";
import { openPayload, sealPayload } from "./payload-seal";
import {
  formatProposalToken,
  nonceMatches,
  parseProposalToken,
} from "./token";

/** Errors a transport maps to an appropriate status code. */
export type ProposeApplyErrorCode =
  | "forbidden" // resolver/authz gate refused
  | "not_found" // unknown tool / token row
  | "not_proposable" // tool has no dryRun (read tool or misconfigured mutate)
  | "invalid_token" // malformed token / nonce mismatch
  | "expired" // TTL elapsed (or row already swept to expired)
  | "consumed" // already applied/rejected — single-use violated
  | "execute_failed"; // apply's execute threw

export class ProposeApplyError extends Error {
  constructor(
    public readonly code: ProposeApplyErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ProposeApplyError";
  }
}

export interface ProposeResult {
  /** Opaque proposal token (`propose:<rowId>.<nonce>`). */
  token: string;
  /** Human/model-facing one-line summary of what `apply` will do. */
  summary: string;
  /** The effect of THIS call (see `aiCallEffect`). */
  effect: "mutate" | "destructive";
  /**
   * What apply will run, for the card's raw view, with every secret masked. The
   * real payload never leaves the server.
   */
  payload: unknown;
  /** What an update changes, in plain words (shown on the card). */
  changes?: AiChangeRow[];
  /** Readable rows of what the proposal does (shown on the card instead of raw JSON). */
  details: AiPreviewDetail[];
  /** Audit row id (== the rowId inside the token). */
  toolCallId: string;
  /** Hard expiry of the proposal. */
  expiresAt: Date;
}

export interface ApplyResult {
  toolCallId: string;
  result: unknown;
}

/**
 * Read-only description of a proposal, resolved from its token WITHOUT consuming
 * it. Powers the post-confirm-card acknowledgment turn (the model reacting to a
 * human apply/decline): the caller needs the tool name + stored summary + the
 * owning conversation + current status, but must NOT apply anything. The nonce
 * is verified so a guessed/forged token reveals nothing.
 */
export interface ProposalDescription {
  rowId: string;
  toolName: string;
  /** Lifecycle status: proposed | applied | rejected | expired | failed. */
  status: string;
  /** The chat conversation the proposal was created in (if any). */
  conversationId?: string;
  /** The one-line summary captured at propose time (resultSnapshot.summary). */
  summary?: string;
  /**
   * What the applied call returned, as the model may see it. Kept for a short
   * while (`PROPOSAL_RESULT_TTL_MS`), so it can be missing.
   */
  result?: unknown;
}

interface ProposeApplyDeps {
  registry: AiToolRegistry;
  resolver: AiToolResolver;
  store: AiToolCallStore;
  /** Optional bus; when present, `ai.toolCalled` is emitted (best-effort). */
  eventBus?: EventBus;
  /** Finds the secrets in a call's arguments. Default: by schema and field name only. */
  redactInput?: ToolInputRedactor;
  /** The resource types a card can name by field name (from all contracts). */
  getResourceTypes?: () => ReadonlySet<string>;
}

function auditPrincipalOf(principal: AuthUser): AuditPrincipal {
  // Services bypass the registry entirely; the resolver gate below also refuses
  // them, but we guard here so the audit row never records a "service" kind.
  if (principal.type === "service") {
    throw new ProposeApplyError(
      "forbidden",
      "Service principals cannot drive AI tools.",
    );
  }
  return { kind: principal.type, id: principal.id };
}

/**
 * The required access rules the principal does NOT hold, so a `forbidden` error
 * can name the missing permission (the assistant relays it to the user). Returns
 * `[]` for the `"*"` admin escape. Never includes anything the principal has.
 */
function missingRules({
  principal,
  tool,
}: {
  principal: AuthUser;
  tool: RegisteredAiTool;
}): string[] {
  const have =
    "accessRules" in principal ? (principal.accessRules ?? []) : [];
  if (have.includes("*")) return [];
  return tool.requiredAccessRules.filter((rule) => !have.includes(rule));
}

/** A `forbidden` message that names the missing rule(s) when known. */
function forbiddenMessage({
  principal,
  tool,
}: {
  principal: AuthUser;
  tool: RegisteredAiTool;
}): string {
  const missing = missingRules({ principal, tool });
  return missing.length > 0
    ? `Forbidden: ${tool.id} (missing permission: ${missing.join(", ")})`
    : `Forbidden: ${tool.id}`;
}

function emitToolCalled({
  eventBus,
  principal,
  transport,
  tool,
  effect,
  status,
}: {
  eventBus?: EventBus;
  principal: AuditPrincipal;
  transport: "chat" | "mcp" | "automation";
  tool: RegisteredAiTool;
  effect: AiToolEffect;
  status: "proposed" | "applied" | "failed";
}): void {
  if (!eventBus) return;
  // Fire-and-forget: a delivery failure must never block or fail the tool call
  // itself. The hook is `bestEffort`, so the bus logs the failure.
  void eventBus.emit({
    hook: aiHooks.toolCalled,
    payload: {
      principalKind: principal.kind,
      principalId: principal.id,
      transport,
      toolName: tool.id,
      effect,
      status,
    },
  });
}

/**
 * The transport-agnostic two-step propose -> apply service (§8, §13.4).
 *
 * `propose` runs the mutating tool's `dryRun` (the mature validateDefinition /
 * renderConfig pattern), persists a `proposed` audit row, and returns a token.
 * `apply` parses + validates the token, re-checks authorization (rules may have
 * changed since propose), and commits via `execute` — atomic single-use.
 *
 * Read-effect tools are NOT proposable: they run directly via the transport,
 * never through this gate.
 */
export function createProposeApplyService({
  registry,
  resolver,
  store,
  eventBus,
  redactInput = createToolInputRedactor(),
  getResourceTypes = () => new Set<string>(),
}: ProposeApplyDeps) {
  return {
    async propose({
      principal,
      toolName,
      input,
      transport,
      conversationId,
      rpcClient,
    }: {
      principal: AuthUser;
      toolName: string;
      input: unknown;
      transport: "chat" | "mcp";
      conversationId?: string;
      /** USER-scoped client (bound to the originating user) for the dry-run. */
      rpcClient: RpcClient;
    }): Promise<ProposeResult> {
      const auditPrincipal = auditPrincipalOf(principal);
      const tool = registry.findTool(toolName);
      if (!tool) {
        throw new ProposeApplyError("not_found", `Unknown tool: ${toolName}`);
      }
      // Authz gate (decision 5) — the same predicate the handler enforces, plus
      // the tool's transport restriction.
      if (!(await resolver.isAllowedAsync({ principal, tool, transport }))) {
        throw new ProposeApplyError(
          "forbidden",
          forbiddenMessage({ principal, tool }),
        );
      }
      // Only mutate/destructive tools with a dryRun are proposable.
      if (tool.effect === "read" || !tool.dryRun) {
        throw new ProposeApplyError(
          "not_proposable",
          `Tool "${toolName}" is not a proposable mutating tool.`,
        );
      }

      // Validate the input against the tool's own schema BEFORE dry-running so
      // a malformed call is rejected without side effects.
      const parsed = tool.input.safeParse(input);
      if (!parsed.success) {
        throw new ProposeApplyError(
          "execute_failed",
          `Invalid arguments for ${toolName}: ${parsed.error.message}`,
        );
      }

      assertNoMaskedValues({ tool, input: parsed.data });

      const argsHash = hashToolArgs(parsed.data);
      const preview = await namedProposal({
        preview: await tool.dryRun({
          input: parsed.data,
          principal,
          rpcClient,
          transport,
        }),
        tool,
        toolName,
        resourceTypes: getResourceTypes(),
        rpcClient,
      });

      const effect =
        aiCallEffect({ tool, input: parsed.data }) === "destructive"
          ? "destructive"
          : "mutate";
      // Everything below that is shown or kept in the clear goes through this.
      const { secrets } = await redactInput({
        schema: tool.input,
        input: parsed.data,
      });
      const summary = maskSecretValues({ value: preview.summary, secrets });

      const { row, nonce } = await store.createProposal({
        principal: auditPrincipal,
        transport,
        conversationId,
        toolName,
        effect,
        argsHash,
        proposedPayload: sealPayload(preview.payload),
        resultSnapshot: { summary },
      });

      emitToolCalled({
        eventBus,
        principal: auditPrincipal,
        transport,
        tool,
        effect,
        status: "proposed",
      });

      const shownPayload = await redactInput({
        schema: tool.input,
        input: preview.payload,
      });
      return {
        token: formatProposalToken({ rowId: row.id, nonce }),
        summary,
        effect,
        payload: maskSecretValues({ value: shownPayload.value, secrets }),
        changes: maskSecretValues({
          value: changeRowsFor({ preview, input: tool.input }),
          secrets,
        }),
        details: maskSecretValues({
          value: previewDetailsFor({
            // From the masked payload, which knows the secrets of plugin configs
            // the tool's own schema does not describe.
            preview: { ...preview, payload: shownPayload.value },
            input: tool.input,
          }),
          secrets,
        }),
        toolCallId: row.id,
        expiresAt: row.proposalExpiresAt ?? new Date(),
      };
    },

    /**
     * Resolve a proposal token to a read-only description WITHOUT consuming it.
     * Returns undefined for a malformed token, an unknown row, or a nonce
     * mismatch (so a forged token leaks nothing). Does NOT check TTL/status -
     * the caller inspects `status` itself (an applied proposal is expected here).
     */
    async describeProposal({
      token,
    }: {
      token: string;
    }): Promise<ProposalDescription | undefined> {
      const parsedToken = parseProposalToken(token);
      if (!parsedToken) return undefined;
      const row = await store.getProposal(parsedToken.rowId);
      if (!row || !row.proposalNonce) return undefined;
      if (
        !nonceMatches({
          candidate: parsedToken.nonce,
          stored: row.proposalNonce,
        })
      ) {
        return undefined;
      }
      const snapshot = row.resultSnapshot;
      const summary =
        snapshot && typeof snapshot.summary === "string"
          ? snapshot.summary
          : undefined;
      return {
        rowId: row.id,
        toolName: row.toolName,
        status: row.status,
        conversationId: row.conversationId ?? undefined,
        summary,
        result: snapshot?.result,
      };
    },

    async apply({
      principal,
      token,
      rpcClient,
    }: {
      principal: AuthUser;
      token: string;
      transport?: "chat" | "mcp";
      /** USER-scoped client (bound to the originating user) for the commit. */
      rpcClient: RpcClient;
    }): Promise<ApplyResult> {
      const auditPrincipal = auditPrincipalOf(principal);

      const parsedToken = parseProposalToken(token);
      if (!parsedToken) {
        throw new ProposeApplyError("invalid_token", "Malformed proposal token.");
      }

      // Fetch first to validate the nonce + status + TTL with precise errors
      // (the atomic consume below is the single-use authority, but we want a
      // constant-time nonce compare and clear 410/409 distinctions).
      const existing = await store.getProposal(parsedToken.rowId);
      if (!existing || !existing.proposalNonce) {
        throw new ProposeApplyError("not_found", "Unknown proposal token.");
      }
      if (
        !nonceMatches({
          candidate: parsedToken.nonce,
          stored: existing.proposalNonce,
        })
      ) {
        // Constant-time mismatch — treat as invalid, never reveal which part.
        throw new ProposeApplyError("invalid_token", "Invalid proposal token.");
      }
      if (existing.status !== "proposed") {
        // Already applied / rejected / expired — single-use.
        throw new ProposeApplyError(
          existing.status === "expired" ? "expired" : "consumed",
          `Proposal is no longer applicable (status: ${existing.status}).`,
        );
      }
      if (
        existing.proposalExpiresAt &&
        existing.proposalExpiresAt.getTime() <= Date.now()
      ) {
        throw new ProposeApplyError("expired", "Proposal token has expired.");
      }

      const tool = registry.findTool(existing.toolName);
      if (!tool) {
        throw new ProposeApplyError(
          "not_found",
          `Tool "${existing.toolName}" is no longer registered.`,
        );
      }
      // Re-check authz at apply time — the principal's rules may have changed
      // since propose (narrowing runs live, §6.3).
      if (!(await resolver.isAllowedAsync({ principal, tool }))) {
        throw new ProposeApplyError(
          "forbidden",
          forbiddenMessage({ principal, tool }),
        );
      }

      // Read before the consume, which clears it. An unreadable payload (the
      // platform key changed) leaves the proposal open instead of using it up.
      let storedPayload: unknown;
      try {
        storedPayload = openPayload(existing.proposedPayload);
      } catch {
        throw new ProposeApplyError(
          "execute_failed",
          "This proposal can no longer be read. Ask for the change again.",
        );
      }

      // Atomic single-use consume: only one caller wins the proposed -> applied
      // transition. A concurrent second apply gets `undefined`. The applier
      // principal is stamped into the row so the audit records WHO applied,
      // even if it differs from the proposer (P3 review item 1).
      const consumed = await store.consumeProposal({
        rowId: parsedToken.rowId,
        applier: auditPrincipal,
      });
      if (!consumed) {
        throw new ProposeApplyError(
          "consumed",
          "Proposal token was already consumed.",
        );
      }

      // Belt-and-suspenders (P3 review item 2): re-parse the SERVER-STORED
      // payload against the tool's own input schema before executing. `apply`
      // executes ONLY the server-stored payload captured at propose time — never
      // any caller-supplied arguments — so this guards against a payload that no
      // longer satisfies the (possibly evolved) schema.
      // The payload went through a JSON round trip, so ISO date strings are
      // coerced back to `Date`s at the schema's date positions first.
      const repared = tool.input.safeParse(
        coerceDateValues(storedPayload, tool.input),
      );
      const fail = async (message: string): Promise<ProposeApplyError> => {
        emitToolCalled({
          eventBus,
          principal: auditPrincipal,
          transport: consumed.transport,
          tool,
          effect: consumed.effect,
          status: "failed",
        });
        // Best-effort: the caller must get the tool's error, not the log's.
        try {
          const { secrets } = await redactInput({
            schema: tool.input,
            input: storedPayload,
          });
          await store.finishProposal({
            rowId: consumed.id,
            outcome: {
              ok: false,
              error: maskSecretValues({ value: message, secrets }),
            },
          });
        } catch {
          // The row keeps saying the proposal was used, which is true.
        }
        return new ProposeApplyError("execute_failed", message);
      };
      if (!repared.success) {
        throw await fail(
          `Stored proposal payload for ${tool.id} no longer matches its input schema: ${repared.error.message}`,
        );
      }

      try {
        // The shared executor re-applies the transport restriction and the
        // access gate, then runs the tool as the principal through the
        // user-scoped client. The payload was validated above.
        const { output: result, modelOutput } = await executeTool({
          tool,
          input: repared.data,
          principal,
          transport: consumed.transport,
          rpcClient,
          resolver,
          validateInput: false,
        });
        emitToolCalled({
          eventBus,
          principal: auditPrincipal,
          transport: consumed.transport,
          tool,
          effect: consumed.effect,
          status: "applied",
        });
        // The assistant answers the approval in a turn of its own, maybe on
        // another server, and needs what the call returned to do so.
        if (consumed.conversationId) {
          await store
            .finishProposal({
              rowId: consumed.id,
              outcome: {
                ok: true,
                resultSnapshot: scrubContent({
                  ...consumed.resultSnapshot,
                  ...(modelOutput === undefined ? {} : { result: modelOutput }),
                }),
              },
            })
            .catch(() => {});
        }
        return { toolCallId: consumed.id, result };
      } catch (error) {
        throw await fail(
          extractErrorMessage(error, "Apply failed during execute."),
        );
      }
    },
  };
}

export type ProposeApplyService = ReturnType<typeof createProposeApplyService>;
