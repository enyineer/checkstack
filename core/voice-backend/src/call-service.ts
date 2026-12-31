import { type DirectAcknowledgeService } from "@checkstack/notification-backend-api";
import { and, desc, eq, gt, inArray, isNull, sql, or } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import type { EmitHookFn, SafeDatabase } from "@checkstack/backend-api";
import type { ConnectionTestResult, Logger } from "@checkstack/common";
import { extractErrorMessage, resolveText } from "@checkstack/common";
import {
  type CallConversationEngine,
  type FlowNodeRegistry,
  type SpeechTranscriber,
  type TtsResult,
  type TtsSynthesizer,
  type VoiceProvider,
  createCallSpeech,
} from "@checkstack/voice-backend-api";
import {
  defaultCallFlowGraph,
  fillerPhrases,
  initialInterpreterState,
  thinkingSoundPcm,
  THINKING_CYCLE_MS,
  type CallEvent,
  type CallRecord,
  type FlowGraph,
  type FlowLanguage,
  type CompiledCallFlow,
  type SpeechReply,
} from "@checkstack/voice-common";
import { readAheadForCall } from "./read-ahead";
import { createCallResponder } from "./assistant-responder";
import { callFillers } from "./call-fillers";
import {
  readCallContext,
  type CallContext,
  type CalleeTimeZone,
} from "./call-context";
import {
  claimCall,
  coveredByCalls,
  isTooLate,
  LIVE_CALL_SILENCE_MS,
  nextWaiting,
  settleCall,
  skipCall,
  TOO_LATE_REASON,
  waitingTogether,
  type SettledCall,
} from "./call-queue";
import { applyCallEvent, eventDetail, isTerminalStatus } from "./call-state";
import type { ProviderMonitor } from "./provider-monitor";
import { isDialable, normalizeAddress } from "./call-variables";
import { composeAssistantTexts, composeRewrites } from "./compose";
import { compileForCall } from "./compile-for-call";
import { assertValidGraph, type FlowService } from "./flow-service";
import type { ProviderConfigService } from "./provider-config";
import type { ProviderRegistry } from "./provider-registry";
import {
  callRecords,
  type CallRecordRow,
  type CallTimelineEntry,
} from "./schema";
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
  /** The language of a draft flow (`graph`); a stored flow brings its own. */
  language?: FlowLanguage;
  /** An explicit flow graph (a test call of a draft); otherwise the flow is resolved. */
  graph?: FlowGraph;
  requestedFlowId?: string;
  teamId?: string;
  variables: Record<string, string>;
  /** What the alert knows beyond the variables (ids, its schedule's zone). */
  context?: CallContext;
  providerId?: string;
  notificationId?: string;
  ackActionId?: string;
  strategyQualifiedId?: string;
}

/** One cycle of the thinking sound, as the providers that play audio get it. */
async function thinkingSound(): Promise<TtsResult> {
  return {
    audio: await thinkingSoundPcm(),
    format: "pcm_s16le_8k",
    durationMs: THINKING_CYCLE_MS,
  };
}

/** A failure the platform noticed itself: nothing says whose side it is on. */
function failedEvent({
  callId,
  detail,
}: {
  callId: string;
  detail: string;
}): CallEvent {
  return {
    type: "failed",
    callId,
    at: new Date().toISOString(),
    failure: {
      cause: "unknown",
      message: detail.slice(0, 500) || "The call failed",
    },
  };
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

async function lastTestCallAt({
  db,
  userId,
}: {
  db: Pick<Db, "select">;
  userId: string;
}): Promise<Date | undefined> {
  const [row] = await db
    .select({ createdAt: callRecords.createdAt })
    .from(callRecords)
    .where(
      and(eq(callRecords.userId, userId), isNull(callRecords.notificationId)),
    )
    .orderBy(desc(callRecords.createdAt))
    .limit(1);
  return row?.createdAt;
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
  /** Longest a call waits for its speech before it is dialed; 15 seconds by default. */
  prepareBeforeDialMs?: number;
  /** Speech to text for providers that record the caller's answer themselves. */
  stt: SpeechTranscriber;
  directAcknowledge: () => DirectAcknowledgeService | undefined;
  /** Told what every call says about its provider (see `provider-monitor.ts`). */
  monitor: Pick<ProviderMonitor, "observe">;
  conversationEngine: () => CallConversationEngine | undefined;
  /** The zone to tell a person local times in; see `call-context.ts`. */
  calleeTimeZone: CalleeTimeZone;
  /** The AI connection chosen for calls (the voice setting), or undefined for none. */
  assistantConnectionId: () => Promise<string | undefined>;
  /** Whether calls play the sound heard while an answer is worked out. */
  thinkingSoundEnabled: () => Promise<boolean>;
  /** Whether calls say a short phrase while the assistant takes a moment. */
  fillerPhrasesEnabled: () => Promise<boolean>;
  /** Whether callers may interrupt the call by speaking over it. */
  bargeInEnabled: () => Promise<boolean>;
  /** Put the placement job on the queue (one job per `jobId`, on one pod). */
  enqueue: (args: {
    callId: string;
    /** Defaults to the call id: requesting a call again queues it once. */
    jobId?: string;
    delaySeconds?: number;
  }) => Promise<void>;
  /** Told about every ended call in the transaction that ends it. */
  onFinished: (
    args: SettledCall["finished"][number] & {
      tx: Parameters<EmitHookFn>[0]["tx"];
    },
  ) => Promise<void>;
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

  async function getRecord({
    callId,
  }: {
    callId: string;
  }): Promise<CallRecordRow | undefined> {
    const [row] = await db
      .select()
      .from(callRecords)
      .where(eq(callRecords.callId, callId));
    return row;
  }

  /**
   * Handle one event a provider reports. The call row is locked while the
   * event is applied, so events arriving on different pods apply in turn.
   *
   * A call that chose "acknowledge" resolves the handle after the event is
   * stored, and is marked resolved only once that succeeded. Otherwise this
   * REJECTS, so the provider never says it was acknowledged, and reporting the
   * event again tries again.
   */
  /**
   * Keep the assistant's texts on the call record, where webhook providers read
   * them. Merged into the stored state, which events of the call also write.
   * Best effort: without it a pod speaks the fallback text.
   */
  async function storeComposed({
    callId,
    composed,
  }: {
    callId: string;
    composed: Record<string, string>;
  }): Promise<void> {
    if (Object.keys(composed).length === 0) return;
    try {
      await db
        .update(callRecords)
        .set({
          interpreterState: sql`${callRecords.interpreterState} || ${JSON.stringify({ composed })}::jsonb`,
        })
        .where(eq(callRecords.callId, callId));
    } catch (error) {
      logger.warn(
        `[voice] Could not store the assistant's texts of call ${callId}: ${extractErrorMessage(error)}`,
      );
    }
  }

  /** Beside the call, never awaited by it (see `read-ahead.ts`). */
  function readAhead({ call }: { call: CallRecordRow }): void {
    void readAheadForCall({
      call,
      engine: deps.conversationEngine(),
      connectionId: deps.assistantConnectionId,
      log: (message) =>
        logger.debug(`[voice] Call ${call.callId}: ${message}`),
    });
  }

  async function handleEvent({
    event,
    fromProvider = false,
  }: {
    event: CallEvent;
    /** The provider said so (not the platform): it says how the provider is doing. */
    fromProvider?: boolean;
  }): Promise<void> {
    const now = new Date();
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
      const needsAck =
        update.outcome === "acknowledge" &&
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
          updatedAt: now,
        })
        .where(eq(callRecords.callId, row.callId));
      const updated: CallRecordRow = {
        ...row,
        status: update.status,
        outcome: update.outcome,
        digits: update.digits,
        timeline: update.timeline,
        interpreterState: update.interpreterState,
        updatedAt: now,
      };
      const settled =
        update.finished && !isTerminalStatus({ status: row.status })
          ? await settleCall({
              tx,
              call: updated,
              wasPlaced: row.status !== "queued",
              detail: eventDetail({ event }),
              failure: event.type === "failed" ? event.failure : undefined,
              now,
            })
          : undefined;
      for (const finished of settled?.finished ?? []) {
        await deps.onFinished({ ...finished, tx });
      }
      return {
        row: updated,
        needsAck,
        settled,
        wasOpen: !isTerminalStatus({ status: row.status }),
      };
    });
    if (!result) {
      logger.warn(
        `[voice] Event ${event.type} for unknown call ${event.callId}`,
      );
      return;
    }
    if (fromProvider && result.wasOpen)
      await observeProvider({ event, call: result.row, at: now });
    if (result.settled)
      await afterCall({ call: result.row, settled: result.settled });
    if (result.needsAck) await resolveAcknowledge({ row: result.row });
    // Again on answering: a long ring outlives what was read when dialing.
    if (event.type === "answered" && result.wasOpen)
      readAhead({ call: result.row });
  }

  /**
   * What an event of a call says about the provider. Never fails the call: the
   * next call or scheduled check says it again.
   */
  async function observeProvider({
    event,
    call,
    at,
  }: {
    event: CallEvent;
    call: CallRecordRow;
    at: Date;
  }): Promise<void> {
    if (
      event.type === "digits" ||
      event.type === "speech" ||
      event.type === "timeout"
    ) {
      return;
    }
    try {
      await deps.monitor.observe({
        providerId: call.providerId,
        observation: {
          at,
          source: "call",
          ...(event.type === "failed"
            ? {
                ok: false,
                failure: event.failure,
                destination: call.toAddress,
                callId: call.callId,
                alertId: call.notificationId ?? undefined,
              }
            : { ok: true, checked: "call" }),
        },
      });
    } catch (error) {
      logger.warn(
        `[voice] Could not record what call ${call.callId} says about the provider: ${extractErrorMessage(error)}`,
      );
    }
  }

  /**
   * The number is free: queue the next call and whatever else waits for it. Best effort,
   * the rows are committed and the sweep queues a call that lost its job.
   */
  async function afterCall({
    call,
    settled,
  }: {
    call: CallRecordRow;
    settled: SettledCall;
  }): Promise<void> {
    const [{ detail, willRetry } = { detail: undefined, willRetry: false }] =
      settled.finished;
    if (detail !== undefined && !settled.finished[0]?.notNeeded) {
      logger.warn(
        `[voice] Call ${call.callId} did not reach anybody: ${detail}.${willRetry ? " Calling again." : ""}`,
      );
    }
    try {
      if (settled.next) {
        const { callId, delaySeconds } = settled.next;
        await deps.enqueue({
          callId,
          // The call may have had a job of its own under its id before.
          jobId: `${callId}~after-${call.callId}`,
          delaySeconds,
        });
      }
      const next = await nextWaiting({
        db,
        to: call.toAddress,
        exceptCallId: settled.next?.callId,
      });
      if (next) {
        await deps.enqueue({
          callId: next,
          jobId: `${next}~after-${call.callId}`,
        });
      }
    } catch (error) {
      logger.warn(
        `[voice] Could not queue the next call after ${call.callId}; it is tried again within minutes: ${extractErrorMessage(error)}`,
      );
    }
  }

  /** Whether the alert behind a call is still open. When that cannot be told, the call is made. */
  async function isStillNeeded({
    call,
  }: {
    call: CallRecordRow;
  }): Promise<boolean> {
    const service = deps.directAcknowledge();
    if (!service || !call.ackActionId || !call.strategyQualifiedId) return true;
    return service.isStillNeeded({
      actionId: call.ackActionId,
      strategyQualifiedId: call.strategyQualifiedId,
      userId: call.userId,
    });
  }

  /**
   * End the waiting calls that are not wanted anymore, and return one of those
   * that are. A call that ends may hand its place to another alert, which is
   * then looked at as well. So are the alerts the calls cover, or the call
   * would announce more alerts than are open.
   */
  async function firstPlaceable({
    callId,
  }: {
    callId: string;
  }): Promise<CallRecordRow | undefined> {
    let asked: string | undefined = callId;
    while (asked !== undefined) {
      const now = new Date();
      const waiting = await waitingTogether({ db, callId: asked, now });
      const [first] = waiting;
      if (!first) return;
      let ended = false;
      for (const call of waiting) {
        if (isTooLate({ call, now })) {
          await fail({ callId: call.callId, detail: TOO_LATE_REASON });
          ended = true;
        } else if (!(await isStillNeeded({ call }))) {
          await skip({ call, now });
          ended = true;
        }
      }
      if (!ended) {
        const covered = await coveredByCalls({
          db,
          callIds: waiting.map((call) => call.callId),
        });
        for (const call of covered) {
          if (!(await isStillNeeded({ call }))) await skip({ call, now });
        }
        return first;
      }
      asked = await nextWaiting({
        db,
        to: first.toAddress,
        exceptCallId: undefined,
      });
    }
  }

  const skip = ({ call, now }: { call: CallRecordRow; now: Date }) =>
    db.transaction(async (tx) => {
      const settled = await skipCall({ tx, call, now });
      for (const finished of settled?.finished ?? [])
        await deps.onFinished({ ...finished, tx });
    });

  /**
   * Give up a claimed call that is not wanted anymore, before anything rings.
   * The alerts it covered that are still open get a call of their own.
   */
  async function dropClaimed({ call }: { call: CallRecordRow }): Promise<void> {
    const settled = await db.transaction(async (tx) => {
      const result = await skipCall({
        tx,
        call,
        now: new Date(),
        from: "placing",
      });
      for (const finished of result?.finished ?? [])
        await deps.onFinished({ ...finished, tx });
      return result;
    });
    if (settled) await afterCall({ call, settled });
  }

  /**
   * The provider is used from here on: until then a claimed call only prepares
   * its speech, and does not stand in the way of the provider check.
   */
  async function markDialing({ callId }: { callId: string }): Promise<void> {
    const entry: CallTimelineEntry = {
      status: "placing",
      at: new Date().toISOString(),
    };
    await db
      .update(callRecords)
      .set({
        timeline: sql`${callRecords.timeline} || ${JSON.stringify([entry])}::jsonb`,
        updatedAt: new Date(),
      })
      .where(
        and(eq(callRecords.callId, callId), eq(callRecords.status, "placing")),
      );
  }

  /** End a call the platform itself gave up on. */
  const fail = ({ callId, detail }: { callId: string; detail: string }) =>
    handleEvent({ event: failedEvent({ callId, detail }) });

  /** A provider that throws instead of reporting says nothing about whose side it is on. */
  const failedByProvider = ({
    callId,
    detail,
  }: {
    callId: string;
    detail: string;
  }) =>
    handleEvent({
      event: failedEvent({ callId, detail }),
      fromProvider: true,
    });

  /** A key mapped to acknowledge resolves the notification exactly like a chat button. */
  async function resolveAcknowledge({
    row,
  }: {
    row: CallRecordRow;
  }): Promise<void> {
    if (!row.ackActionId || !row.strategyQualifiedId) return;
    const service = deps.directAcknowledge();
    if (!service) {
      throw new Error("The acknowledgement could not be recorded");
    }
    const outcome = await service.acknowledge({
      actionId: row.ackActionId,
      strategyQualifiedId: row.strategyQualifiedId,
      userId: row.userId,
      // One per attempt: a failed attempt must not make the next one look
      // already processed. The acknowledge action itself can run twice.
      replayKey: `voice:${row.callId}:acknowledge:${crypto.randomUUID()}`,
    });
    const stored =
      outcome.status === "done" || outcome.status === "already-done";
    if (stored) {
      await db
        .update(callRecords)
        .set({ ackResolvedAt: new Date() })
        .where(eq(callRecords.callId, row.callId));
    }
    await appendTimeline({
      callId: row.callId,
      entry: {
        status: "acknowledgement",
        at: new Date().toISOString(),
        detail: `${outcome.status}: ${outcome.message}`,
      },
    });
    if (!stored) {
      logger.warn(
        `[voice] Call ${row.callId}: acknowledgement ${outcome.status}: ${outcome.message}`,
      );
      throw new Error("The acknowledgement could not be recorded");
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

    /** An event a provider reports from outside `placeCall` (a webhook). */
    handleProviderEvent: ({ event }: { event: CallEvent }) =>
      handleEvent({ event, fromProvider: true }),

    /** Whether a call of the provider is running (and recently reported). */
    async hasLiveCall({
      providerId,
      now,
    }: {
      providerId: string;
      now: Date;
    }): Promise<boolean> {
      const [live] = await db
        .select({ callId: callRecords.callId })
        .from(callRecords)
        .where(
          and(
            eq(callRecords.providerId, providerId),
            or(
              inArray(callRecords.status, ["ringing", "answered"]),
              // Dialed, and nothing heard yet.
              and(
                eq(callRecords.status, "placing"),
                sql`${callRecords.timeline} @> '[{"status":"placing"}]'::jsonb`,
              ),
            ),
            gt(
              callRecords.updatedAt,
              new Date(now.getTime() - LIVE_CALL_SILENCE_MS),
            ),
          ),
        )
        .limit(1);
      return live !== undefined;
    },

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
      // A call speaks and listens in the language of the flow it runs.
      let locale = input.language ?? "en";
      let flowId: string | null = null;
      let graph: FlowGraph;
      if (input.graph) {
        graph = await assertValidGraph({
          graph: input.graph,
          nodes: deps.flowNodes,
          language: locale,
        });
      } else {
        const chosen = await deps.flows.resolve({
          requestedFlowId: input.requestedFlowId,
          teamId: input.teamId,
        });
        flowId = chosen.id;
        graph = chosen.graph;
        locale = chosen.language;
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
          // What does not fit is left out: it only words times, so it never stops a call.
          context: readCallContext({ stored: input.context }),
          ackActionId: input.ackActionId ?? null,
          strategyQualifiedId: input.strategyQualifiedId ?? null,
          timeline: [{ status: "queued", at: new Date().toISOString() }],
        })
        .onConflictDoNothing()
        .returning({ callId: callRecords.callId });
      // Asked for again while still waiting: queueing it may have failed the
      // last time. The job id is the call id, so it is never queued twice.
      const earlier =
        inserted.length > 0 ? undefined : await getRecord({ callId });
      if (!earlier || earlier.status === "queued")
        await deps.enqueue({ callId });
      return { callId };
    },

    /**
     * Run one queued call: claim it (so a duplicate job does nothing), let the
     * assistant write its composed texts within the budget, then hand it to
     * the provider and feed every event it reports back through `handleEvent`.
     * Another call than `callId` may be placed: the most urgent one waiting for
     * the same person. Nothing is placed while the number is busy.
     */
    async runCall({ callId: asked }: { callId: string }): Promise<void> {
      const first = await firstPlaceable({ callId: asked });
      if (!first) return;
      const claimed = await claimCall({
        db,
        callId: first.callId,
        to: first.toAddress,
        now: new Date(),
      });
      if (!claimed) return;
      const { callId } = claimed;
      const provider = deps.providers.get(claimed.providerId);
      if (!provider) {
        await fail({
          callId,
          detail: "the phone provider of this call is no longer installed",
        });
        return;
      }
      let placing = false;
      // Ends the speech still being produced for the call once it is over.
      const over = new AbortController();
      try {
        const config = await deps.providerConfig.resolve({
          providerId: provider.id,
        });
        const platformSpeech =
          provider.capabilities?.usesPlatformSpeech === true;
        const context = readCallContext({ stored: claimed.context });
        const timeZone = () =>
          deps.calleeTimeZone({
            userId: claimed.userId,
            channelTimeZone: context.channelTimeZone,
            scheduleTimeZone: context.scheduleTimeZone,
          });
        const written = composeAssistantTexts({
          callId,
          facts: context.facts,
          timeZone: await timeZone(),
          flow: claimed.compiledFlow,
          engine: deps.conversationEngine(),
          connectionId: await deps.assistantConnectionId(),
          variables: claimed.variables,
          locale: claimed.locale,
          calleeUserId: claimed.userId,
          log: (message) => logger.warn(`[voice] Call ${callId}: ${message}`),
        }).then(async (texts) => {
          await storeComposed({ callId, composed: texts });
          return texts;
        });
        // Where Checkstack speaks, the voice prepares what is already known
        // while the assistant still writes.
        const rewrites = platformSpeech
          ? composeRewrites({ flow: claimed.compiledFlow, composed: written })
          : undefined;
        const flow: CompiledCallFlow = withComposed({
          flow: claimed.compiledFlow,
          composed: rewrites ? {} : await written,
        });
        const phrases = (await deps.fillerPhrasesEnabled())
          ? fillerPhrases({ locale: claimed.locale })
          : undefined;
        const speech = platformSpeech
          ? createCallSpeech({
              fillers: phrases && [...phrases.first, ...phrases.longer],
              tts: deps.tts,
              flow,
              nodes: deps.flowNodes,
              locale: claimed.locale,
              signal: over.signal,
              rewrites,
              log: (message) => logger.debug(`[voice] ${message}`),
            })
          : undefined;
        // Dial once the speech is there, so the person who answers hears it at once.
        if (speech) {
          // The assistant has its own time budget; the voice's limit starts after it.
          await written.catch(() => {});
          if (!(await speech.prepared({ maxMs: deps.prepareBeforeDialMs })))
            logger.warn(
              `[voice] The speech of call ${callId} is not ready yet; calling anyway.`,
            );
          // Settled while its speech was prepared (taken over, given up): do not ring.
          const current = await getRecord({ callId });
          if (!current || isTerminalStatus({ status: current.status })) return;
        }
        // Somebody may have taken care of the alert while the call was prepared.
        if (!(await isStillNeeded({ call: claimed }))) {
          await dropClaimed({ call: claimed });
          return;
        }
        await markDialing({ callId });
        readAhead({ call: claimed });
        placing = true;
        await provider.placeCall({
          config,
          request: {
            callId,
            to: claimed.toAddress,
            locale: claimed.locale,
            flow,
            variables: claimed.variables,
          },
          onEvent: (event) => handleEvent({ event, fromProvider: true }),
          tts: speech ?? deps.tts,
          stt: deps.stt,
          assistant: createCallResponder({
            engine: deps.conversationEngine,
            connectionId: deps.assistantConnectionId,
            flow,
            variables: claimed.variables,
            locale: claimed.locale,
            calleeUserId: claimed.userId,
            callId,
            facts: context.facts,
            timeZone,
            history: async () => {
              const record = await getRecord({ callId });
              return record?.interpreterState.history ?? [];
            },
            log: (message) => logger.warn(`[voice] Call ${callId}: ${message}`),
          }),
          fillers:
            phrases &&
            callFillers({
              phrases,
              ready: speech && ((args) => speech.ready(args)),
            }),
          thinkingSound:
            platformSpeech && (await deps.thinkingSoundEnabled())
              ? await thinkingSound()
              : undefined,
          bargeIn: await deps.bargeInEnabled(),
          flowNodes: deps.flowNodes,
          signal: AbortSignal.timeout(CALL_DEADLINE_MS),
        });
      } catch (error) {
        logger.error(
          `[voice] Call ${callId} failed: ${extractErrorMessage(error)}`,
        );
        await (placing ? failedByProvider : fail)({
          callId,
          detail: extractErrorMessage(error),
        });
      } finally {
        over.abort();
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
      const context = readCallContext({ stored: row.context });
      return createCallResponder({
        callId,
        facts: context.facts,
        timeZone: () =>
          deps.calleeTimeZone({
            userId: row.userId,
            channelTimeZone: context.channelTimeZone,
            scheduleTimeZone: context.scheduleTimeZone,
          }),
        engine: deps.conversationEngine,
        connectionId: deps.assistantConnectionId,
        flow: row.compiledFlow,
        variables: row.variables,
        locale: row.locale,
        calleeUserId: row.userId,
        history: async () => row.interpreterState.history ?? [],
        log: (message) => logger.warn(`[voice] Call ${callId}: ${message}`),
      }).respond({ stepId, transcript });
    },

    getRecord,

    /** The time the user's last test call was placed (notification-less calls only). */
    lastTestCallAt: ({ userId }: { userId: string }) =>
      lastTestCallAt({ db, userId }),

    /**
     * Record the call a provider's connection check is about to make, so it
     * counts as a test call of this person on every pod. Undefined while the
     * last one is too recent.
     */
    async startProviderTest({
      userId,
      providerId,
      to,
      now,
    }: {
      userId: string;
      providerId: string;
      to: string;
      now: Date;
    }): Promise<string | undefined> {
      const { compiled } = await compileForCall({
        graph: defaultCallFlowGraph(),
        flowId: null,
        isDraft: false,
        locale: "en",
        variables: {},
        nodes: deps.flowNodes,
        onFallback: () => {},
      });
      return db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${`voice:test-call:${userId}`}, 0))`,
        );
        const lastCallAt = await lastTestCallAt({ db: tx, userId });
        if (testCallCoolingDown({ lastCallAt, now })) return;
        const callId = crypto.randomUUID();
        await tx.insert(callRecords).values({
          callId,
          userId,
          providerId,
          toAddress: to,
          status: "placing",
          compiledFlow: compiled,
          interpreterState: initialInterpreterState(),
          timeline: [
            {
              status: "placing",
              at: now.toISOString(),
              detail: "Connection check of the phone provider",
            },
          ],
          createdAt: now,
          updatedAt: now,
        });
        return callId;
      });
    },

    async finishProviderTest({
      callId,
      result,
    }: {
      callId: string;
      result: ConnectionTestResult;
    }): Promise<void> {
      const event = { callId, at: new Date().toISOString() };
      await handleEvent({
        event: result.ok
          ? { ...event, type: "completed" }
          : {
              ...failedEvent({ callId, detail: result.message }),
              at: event.at,
            },
      });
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
