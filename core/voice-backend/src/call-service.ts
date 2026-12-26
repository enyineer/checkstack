import { type DirectAcknowledgeService } from "@checkstack/notification-backend-api";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { extractErrorMessage, resolveText } from "@checkstack/common";
import {
  type CallConversationEngine,
  type FlowNodeRegistry,
  type SpeechTranscriber,
  type TtsSynthesizer,
  type VoiceProvider,
} from "@checkstack/voice-backend-api";
import {
  initialInterpreterState,
  type CallEvent,
  type CallRecord,
  type FlowGraph,
  type CompiledCallFlow,
  type SpeechReply,
} from "@checkstack/voice-common";
import { createCallResponder } from "./assistant-responder";
import { applyCallEvent, isTerminalStatus } from "./call-state";
import { isDialable, normalizeAddress } from "./call-variables";
import { composeAssistantTexts } from "./compose";
import { compileForCall } from "./compile-for-call";
import { assertValidGraph, type FlowService } from "./flow-service";
import type { ProviderConfigService } from "./provider-config";
import type { ProviderRegistry } from "./provider-registry";
import { callRecords, type CallRecordRow } from "./schema";
import type * as schema from "./schema";

type Db = SafeDatabase<typeof schema>;

/** Longest a provider may take to place and run one call. */
const CALL_DEADLINE_MS = 15 * 60_000;
export const TEST_CALL_COOLDOWN_MS = 30_000;

export interface RequestCallInput {
  /** Idempotency key. Same id twice never dials twice. Random when absent. */
  callId?: string;
  /** The person dialed (the key presser is identified as them). */
  userId: string;
  to: string;
  locale?: string;
  /** An explicit flow graph (a test call of a draft); otherwise the flow is resolved. */
  graph?: FlowGraph;
  requestedFlowId?: string;
  teamId?: string;
  variables: Record<string, string>;
  providerId?: string;
  notificationId?: string;
  ackActionId?: string;
  strategyQualifiedId?: string;
}

export function toCallRecord({ row }: { row: CallRecordRow }): CallRecord {
  return {
    callId: row.callId,
    notificationId: row.notificationId,
    providerId: row.providerId,
    to: row.toAddress,
    status: row.status,
    outcome: row.outcome,
    digits: row.digits,
    timeline: row.timeline,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Whether `requesterId` may read a call record: only the person it was placed
 * to (a test call is their own). Pure, pinned by a test.
 */
export function canReadCall({
  callUserId,
  requesterId,
}: {
  callUserId: string;
  requesterId: string;
}): boolean {
  return callUserId === requesterId;
}

/** True when a new test call must wait: the last one was placed under the cooldown ago. */
export function testCallCoolingDown({
  lastCallAt,
  now,
}: {
  lastCallAt: Date | undefined;
  now: Date;
}): boolean {
  return (
    lastCallAt !== undefined &&
    now.getTime() - lastCallAt.getTime() < TEST_CALL_COOLDOWN_MS
  );
}

export interface CallServiceDeps {
  db: Db;
  logger: Logger;
  flows: FlowService;
  /** The installed flow node types: they compile and run every node of a call. */
  flowNodes: FlowNodeRegistry;
  providers: ProviderRegistry;
  providerConfig: ProviderConfigService;
  tts: TtsSynthesizer;
  /** Speech to text for providers that record the caller's answer themselves. */
  stt: SpeechTranscriber;
  directAcknowledge: () => DirectAcknowledgeService | undefined;
  conversationEngine: () => CallConversationEngine | undefined;
  /** The AI connection chosen for calls (the voice setting), or undefined for none. */
  assistantConnectionId: () => Promise<string | undefined>;
  /** Put the placement job on the queue (one job per callId, on one pod). */
  enqueue: (args: { callId: string }) => Promise<void>;
  onFinished: (args: { record: CallRecordRow }) => Promise<void>;
}

export function createCallService(deps: CallServiceDeps) {
  const { db, logger } = deps;

  async function requireProvider({
    providerId,
  }: {
    providerId?: string;
  }): Promise<VoiceProvider> {
    const id = providerId ?? (await deps.providerConfig.getActiveId());
    if (!id) {
      throw new ORPCError("PRECONDITION_FAILED", {
        message:
          "No phone provider is active. An administrator has to choose one under Phone provider in the voice call settings.",
      });
    }
    const provider = deps.providers.get(id);
    if (!provider) {
      throw new ORPCError("PRECONDITION_FAILED", {
        message: "This phone provider is not installed.",
      });
    }
    return provider;
  }

  /**
   * Handle one event a provider reports. The call row is locked while the
   * event is applied, so events arriving on different pods apply in turn, and
   * the acknowledge handle is claimed in the same transaction so a duplicate
   * key press resolves it at most once.
   */
  async function handleEvent({ event }: { event: CallEvent }): Promise<void> {
    const result = await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(callRecords)
        .where(eq(callRecords.callId, event.callId))
        .for("update");
      if (!row) return;
      const update = applyCallEvent({
        call: row,
        event,
        nodes: deps.flowNodes,
      });
      const claimAck =
        update.acknowledged &&
        row.ackActionId !== null &&
        row.ackResolvedAt === null;
      await tx
        .update(callRecords)
        .set({
          status: update.status,
          outcome: update.outcome,
          digits: update.digits,
          timeline: update.timeline,
          interpreterState: update.interpreterState,
          ...(claimAck ? { ackResolvedAt: new Date() } : {}),
          updatedAt: new Date(),
        })
        .where(eq(callRecords.callId, row.callId));
      return {
        row: { ...row, ...update },
        claimAck,
        wasFinished: isTerminalStatus({ status: row.status }),
        finished: update.finished,
      };
    });
    if (!result) {
      logger.warn(
        `[voice] Event ${event.type} for unknown call ${event.callId}`,
      );
      return;
    }
    if (result.claimAck) await resolveAcknowledge({ row: result.row });
    if (result.finished && !result.wasFinished) {
      await deps.onFinished({ record: result.row });
    }
  }

  /** A key mapped to acknowledge resolves the notification exactly like a chat button. */
  async function resolveAcknowledge({
    row,
  }: {
    row: CallRecordRow;
  }): Promise<void> {
    const service = deps.directAcknowledge();
    if (!service || !row.ackActionId || !row.strategyQualifiedId) return;
    const outcome = await service.acknowledge({
      actionId: row.ackActionId,
      strategyQualifiedId: row.strategyQualifiedId,
      userId: row.userId,
      replayKey: `voice:${row.callId}:acknowledge`,
    });
    await appendTimeline({
      callId: row.callId,
      entry: {
        status: "acknowledgement",
        at: new Date().toISOString(),
        detail: `${outcome.status}: ${outcome.message}`,
      },
    });
    if (outcome.status !== "done" && outcome.status !== "already-done") {
      logger.warn(
        `[voice] Call ${row.callId}: acknowledgement ${outcome.status}: ${outcome.message}`,
      );
    }
  }

  async function appendTimeline({
    callId,
    entry,
  }: {
    callId: string;
    entry: { status: string; at: string; detail?: string };
  }): Promise<void> {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select({ timeline: callRecords.timeline })
        .from(callRecords)
        .where(eq(callRecords.callId, callId))
        .for("update");
      if (!row) return;
      await tx
        .update(callRecords)
        .set({
          timeline: [...row.timeline, entry].slice(-100),
          updatedAt: new Date(),
        })
        .where(eq(callRecords.callId, callId));
    });
  }

  return {
    handleEvent,

    /** Record a call and queue it. Idempotent on `callId`. */
    async requestCall(request: RequestCallInput): Promise<{ callId: string }> {
      // Whatever a person typed ("+49 151 234-567") is dialed in its normal form.
      const input = {
        ...request,
        to: normalizeAddress({ address: request.to }),
      };
      if (!isDialable({ address: input.to })) {
        throw new ORPCError("BAD_REQUEST", {
          message:
            "The number must be in international form (+491512345678) or a sip: address.",
        });
      }
      const provider = await requireProvider({ providerId: input.providerId });
      if (
        !(await deps.providerConfig.isConfigured({ providerId: provider.id }))
      ) {
        throw new ORPCError("PRECONDITION_FAILED", {
          message: `The ${resolveText(provider.label)} provider is not configured yet.`,
        });
      }
      const locale = input.locale ?? "en";
      let flowId: string | null = null;
      let graph: FlowGraph;
      if (input.graph) {
        graph = await assertValidGraph({
          graph: input.graph,
          nodes: deps.flowNodes,
        });
      } else {
        const chosen = await deps.flows.resolve({
          requestedFlowId: input.requestedFlowId,
          teamId: input.teamId,
        });
        flowId = chosen.id;
        graph = chosen.graph;
      }
      const compiledForCall = await compileForCall({
        graph,
        flowId,
        isDraft: input.graph !== undefined,
        locale,
        variables: input.variables,
        nodes: deps.flowNodes,
        onFallback: ({ reason }) =>
          logger.warn(
            `[voice] Flow ${flowId} cannot run (${reason}); the call uses the built-in default flow.`,
          ),
      });
      flowId = compiledForCall.flowId;
      const compiled = compiledForCall.compiled;
      const callId = input.callId ?? crypto.randomUUID();
      const inserted = await db
        .insert(callRecords)
        .values({
          callId,
          notificationId: input.notificationId ?? null,
          userId: input.userId,
          providerId: provider.id,
          toAddress: input.to,
          flowId,
          locale,
          status: "queued",
          compiledFlow: compiled,
          interpreterState: initialInterpreterState(),
          variables: input.variables,
          ackActionId: input.ackActionId ?? null,
          strategyQualifiedId: input.strategyQualifiedId ?? null,
          timeline: [{ status: "queued", at: new Date().toISOString() }],
        })
        .onConflictDoNothing()
        .returning({ callId: callRecords.callId });
      if (inserted.length > 0) await deps.enqueue({ callId });
      return { callId };
    },

    /** Record a queued call that is too old to place. */
    async dropLateCall({
      callId,
      dueAt,
    }: {
      callId: string;
      dueAt: Date;
    }): Promise<void> {
      const [record] = await db
        .select({ status: callRecords.status })
        .from(callRecords)
        .where(eq(callRecords.callId, callId));
      if (record?.status !== "queued") return;
      await handleEvent({
        event: {
          type: "failed",
          callId,
          at: new Date().toISOString(),
          detail: `Not placed: the call was due at ${dueAt.toISOString()}, but the platform was not running then.`,
        },
      });
    },

    /**
     * Run one queued call: claim it (so a duplicate job does nothing), let the
     * assistant write its composed texts within the budget, then hand it to
     * the provider and feed every event it reports back through `handleEvent`.
     */
    async runCall({ callId }: { callId: string }): Promise<void> {
      const [claimed] = await db
        .update(callRecords)
        .set({ status: "placing", updatedAt: new Date() })
        .where(
          and(eq(callRecords.callId, callId), eq(callRecords.status, "queued")),
        )
        .returning();
      if (!claimed) return;
      const fail = (detail: string) =>
        handleEvent({
          event: {
            type: "failed",
            callId,
            at: new Date().toISOString(),
            detail,
          },
        });
      const provider = deps.providers.get(claimed.providerId);
      if (!provider) {
        await fail("The phone provider of this call is no longer installed.");
        return;
      }
      try {
        const config = await deps.providerConfig.resolve({
          providerId: provider.id,
        });
        const composed = await composeAssistantTexts({
          flow: claimed.compiledFlow,
          engine: deps.conversationEngine(),
          connectionId: await deps.assistantConnectionId(),
          variables: claimed.variables,
          locale: claimed.locale,
          calleeUserId: claimed.userId,
        });
        if (Object.keys(composed).length > 0) {
          await db
            .update(callRecords)
            .set({
              interpreterState: { ...claimed.interpreterState, composed },
            })
            .where(eq(callRecords.callId, callId));
        }
        const flow: CompiledCallFlow = withComposed({
          flow: claimed.compiledFlow,
          composed,
        });
        await provider.placeCall({
          config,
          request: {
            callId,
            to: claimed.toAddress,
            locale: claimed.locale,
            flow,
            variables: claimed.variables,
          },
          onEvent: (event) => handleEvent({ event }),
          tts: deps.tts,
          stt: deps.stt,
          assistant: createCallResponder({
            engine: deps.conversationEngine,
            connectionId: deps.assistantConnectionId,
            flow,
            variables: claimed.variables,
            locale: claimed.locale,
            calleeUserId: claimed.userId,
          }),
          flowNodes: deps.flowNodes,
          signal: AbortSignal.timeout(CALL_DEADLINE_MS),
        });
      } catch (error) {
        logger.error(
          `[voice] Call ${callId} failed: ${extractErrorMessage(error)}`,
        );
        await fail(extractErrorMessage(error));
      }
    },

    /**
     * The assistant's decision about a transcript of one call, for a provider
     * that cannot keep the call in one process (webhooks on any pod). Reads the
     * durable call record, so any pod answers the same. Undefined when there is
     * nothing to add.
     */
    async respondToSpeech({
      callId,
      stepId,
      transcript,
    }: {
      callId: string;
      stepId: string;
      transcript: string;
    }): Promise<SpeechReply | undefined> {
      const [row] = await db
        .select()
        .from(callRecords)
        .where(eq(callRecords.callId, callId));
      if (!row || isTerminalStatus({ status: row.status })) return undefined;
      return createCallResponder({
        engine: deps.conversationEngine,
        connectionId: deps.assistantConnectionId,
        flow: row.compiledFlow,
        variables: row.variables,
        locale: row.locale,
        calleeUserId: row.userId,
      }).respond({ stepId, transcript });
    },

    async getRecord({
      callId,
    }: {
      callId: string;
    }): Promise<CallRecordRow | undefined> {
      const [row] = await db
        .select()
        .from(callRecords)
        .where(eq(callRecords.callId, callId));
      return row;
    },

    /** The time the user's last test call was placed (notification-less calls only). */
    async lastTestCallAt({
      userId,
    }: {
      userId: string;
    }): Promise<Date | undefined> {
      const [row] = await db
        .select({ createdAt: callRecords.createdAt })
        .from(callRecords)
        .where(
          and(
            eq(callRecords.userId, userId),
            isNull(callRecords.notificationId),
            gt(callRecords.createdAt, new Date(0)),
          ),
        )
        .orderBy(desc(callRecords.createdAt))
        .limit(1);
      return row?.createdAt;
    },
  };
}

/** The flow handed to a provider: a composed text replaces the compiled `text` (the fallback) of the node that asked for it. */
export function withComposed({
  flow,
  composed,
}: {
  flow: CompiledCallFlow;
  composed: Record<string, string>;
}): CompiledCallFlow {
  return {
    ...flow,
    nodes: flow.nodes.map((node) =>
      node.compose !== undefined && composed[node.id] !== undefined
        ? { ...node, text: composed[node.id]! }
        : node,
    ),
  };
}

export type CallService = ReturnType<typeof createCallService>;
