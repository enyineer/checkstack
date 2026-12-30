import { extractErrorMessage } from "@checkstack/common";
import {
  ANSWER_NOT_RECORDED_TEXT,
  interpretCall,
  reportAnswer,
  understandSpeech,
  type VoiceProviderHost,
} from "@checkstack/voice-backend-api";
import {
  isCompiledListenNode,
  type CallEvent,
  type CompiledCallFlow,
  type InterpreterEvent,
  type SpeechReply,
} from "@checkstack/voice-common";
import {
  resolveTwilioConfig,
  trimTrailingSlashes,
  webhookUrl,
  type TwilioConfig,
} from "./config";
import { statusFailure } from "./failure";
import { TWILIO_PROVIDER_ID, WEBHOOK_PATH } from "./plugin-metadata";
import { parseFormParams, validateTwilioSignature } from "./signature";
import type { TwilioCallRow } from "./schema";
import type { TwilioCallStore } from "./store";
import { hangupTwiml, renderTwiml } from "./twiml";

/** Twilio webhook bodies are a few hundred bytes; refuse anything near this before verifying it. */
export const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;

/**
 * Longest a webhook waits for the assistant. Twilio gives up after 15 seconds
 * and ends the call, so a step's longer assistant time cannot apply here.
 */
export const ASSISTANT_LIMIT_MS = 10_000;

export interface WebhookLogger {
  warn(message: string): void;
  debug(message: string): void;
}

export interface WebhookHandlerDeps {
  store: TwilioCallStore;
  host: Pick<
    VoiceProviderHost,
    "getCall" | "reportEvent" | "respond" | "resolveConfig" | "flowNodes"
  >;
  logger: WebhookLogger;
  now?: () => Date;
  assistantLimitMs?: number;
}

const text = ({ status, body }: { status: number; body: string }) =>
  new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });

const twiml = ({ body }: { body: string }) =>
  new Response(body, {
    status: 200,
    headers: { "content-type": "text/xml; charset=utf-8" },
  });

type StatusEventType =
  "ringing" | "completed" | "busy" | "no_answer" | "failed";

/** Twilio call statuses and the platform event each one means. `undefined`: nothing to report. */
export function eventTypeOfStatus({
  status,
}: {
  status: string;
}): StatusEventType | undefined {
  switch (status) {
    case "ringing": {
      return "ringing";
    }
    case "completed": {
      return "completed";
    }
    case "busy": {
      return "busy";
    }
    case "no-answer": {
      return "no_answer";
    }
    case "failed":
    case "canceled": {
      return "failed";
    }
    // `queued`/`initiated`: nothing happened yet. `in-progress`: the TwiML
    // request is what reports the answer, in the same step that runs the flow.
    default: {
      return undefined;
    }
  }
}

async function readBody({
  req,
}: {
  req: Request;
}): Promise<string | undefined> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_WEBHOOK_BODY_BYTES) return undefined;
  const reader = req.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_WEBHOOK_BODY_BYTES) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

type Param = string | string[] | undefined;
const first = ({ value }: { value: Param }): string | undefined =>
  Array.isArray(value) ? value[0] : value;

interface Turn {
  kind: "twiml" | "gather";
  callId: string;
  turn: number;
  stepId: string | undefined;
  timedOut: boolean;
  params: Record<string, Param>;
}

type TurnResult =
  | { kind: "twiml"; body: string }
  | { kind: "unknown" }
  | { kind: "stale" }
  | { kind: "ahead" };

/** The answer to a turn that is not the one expected next, or undefined for the open one. */
function answeredBefore({
  turn,
  row,
}: {
  turn: Turn;
  row: Pick<TwilioCallRow, "turn" | "lastResponse">;
}): TurnResult | undefined {
  if (turn.turn === row.turn - 1 && row.lastResponse !== null)
    return { kind: "twiml", body: row.lastResponse };
  if (turn.turn < row.turn) return { kind: "stale" };
  if (turn.turn > row.turn) return { kind: "ahead" };
  return undefined;
}

/** The platform event and the interpreter event one webhook request stands for. */
export function eventsOfTurn({
  turn,
  at,
  reply,
}: {
  turn: Turn;
  at: string;
  /** What the assistant decided about the transcript (assistant-mode steps). */
  reply?: SpeechReply;
}): { report: CallEvent; interpret: InterpreterEvent } {
  if (turn.kind === "twiml") {
    return {
      report: { type: "answered", callId: turn.callId, at },
      interpret: { type: "start" },
    };
  }
  const stepId = turn.stepId ?? "";
  const digits = first({ value: turn.params.Digits }) ?? "";
  const speech = first({ value: turn.params.SpeechResult });
  if (digits !== "") {
    return {
      report: { type: "digits", callId: turn.callId, at, stepId, digits },
      interpret: { type: "digits", stepId, digits },
    };
  }
  if (speech !== undefined && speech.trim() !== "" && !turn.timedOut) {
    const confidence = Math.min(
      1,
      Math.max(0, Number(first({ value: turn.params.Confidence }) ?? 0) || 0),
    );
    const heard = speech.slice(0, 2000);
    return {
      report: {
        type: "speech",
        callId: turn.callId,
        at,
        stepId,
        text: heard,
        confidence,
        ...(reply ? { reply } : {}),
      },
      interpret: {
        type: "speech",
        stepId,
        text: heard,
        confidence,
        ...(reply ? { reply } : {}),
      },
    };
  }
  return {
    report: { type: "timeout", callId: turn.callId, at, stepId },
    interpret: { type: "timeout", stepId },
  };
}

/**
 * The webhook endpoints Twilio calls, mounted at `/api/voice-twilio/hooks`:
 *
 * - `POST twiml?callId&turn=0`: the call was answered; returns the first TwiML.
 * - `POST gather?callId&turn=N&step`: a `<Gather>` finished (digits, speech, or
 *   nothing); returns the next TwiML.
 * - `POST status?callId`: call status callbacks (ringing, completed, busy, ...).
 *
 * Every request is verified with `X-Twilio-Signature` BEFORE anything else is
 * looked at, against the PUBLIC address from the config (the pod sits behind a
 * proxy). All state comes from Postgres; a request is applied under the call's
 * lock. A turn that was already answered is answered again with the same
 * TwiML (Twilio retries), an older turn is refused (replay).
 */
export function createWebhookHandler({
  store,
  host,
  logger,
  now = () => new Date(),
  assistantLimitMs = ASSISTANT_LIMIT_MS,
}: WebhookHandlerDeps) {
  /** The result of `work`, or nothing when it takes longer than the limit. */
  async function withinLimit<T>({
    work,
  }: {
    work: Promise<T>;
  }): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), assistantLimitMs);
    });
    try {
      const first = await Promise.race([
        work.then((value) => ({ value })),
        limit,
      ]);
      return first === "late" ? undefined : first.value;
    } finally {
      clearTimeout(timer);
    }
  }

  async function loadConfig(): Promise<TwilioConfig | undefined> {
    try {
      const resolved = resolveTwilioConfig({
        input: await host.resolveConfig({ providerId: TWILIO_PROVIDER_ID }),
      });
      return resolved.ok ? resolved.config : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * The assistant's decision for a spoken answer in an `assistant` listen step.
   * Twilio recognized the words itself; the platform only decides what they
   * mean (and never transcribes again). The step's own phrases are matched
   * FIRST, exactly as for every provider (`understandSpeech`): a plain "yes"
   * costs no AI request. Any failure means no reply: the step falls back to
   * its phrase rules and keys.
   */
  async function assistantReply({
    turn,
    view,
  }: {
    turn: Turn;
    view: { flow: CompiledCallFlow };
  }): Promise<SpeechReply | undefined> {
    const speech = first({ value: turn.params.SpeechResult });
    if (
      turn.kind !== "gather" ||
      turn.timedOut ||
      !speech?.trim() ||
      first({ value: turn.params.Digits })
    )
      return undefined;
    const step = view.flow.nodes.find(
      (candidate) => candidate.id === turn.stepId,
    );
    if (!isCompiledListenNode(step) || step.mode !== "assistant")
      return undefined;
    const confidence = Math.min(
      1,
      Math.max(0, Number(first({ value: turn.params.Confidence }) ?? 0) || 0),
    );
    return understandSpeech({
      step,
      text: speech.slice(0, 2000),
      confidence,
      responder: {
        respond: async ({ stepId, transcript }) => {
          try {
            return await withinLimit({
              work: host.respond({
                providerId: TWILIO_PROVIDER_ID,
                callId: turn.callId,
                stepId,
                transcript,
              }),
            });
          } catch (error) {
            logger.warn(
              `[voice-twilio] Call ${turn.callId}: the assistant failed: ${extractErrorMessage(error)}`,
            );
            return;
          }
        },
      },
    });
  }

  async function handleTurn({
    turn,
    config,
  }: {
    turn: Turn;
    config: TwilioConfig;
  }): Promise<TurnResult> {
    const readCall = () =>
      host.getCall({ providerId: TWILIO_PROVIDER_ID, callId: turn.callId });
    // The assistant may take many seconds, so it is asked before the lock is
    // taken. Whether the turn is still open is decided again under the lock.
    const before = await store.find({ callId: turn.callId });
    if (!before) return { kind: "unknown" };
    const known = answeredBefore({ turn, row: before });
    if (known) return known;
    const heard = await readCall();
    if (!heard) return { kind: "unknown" };
    const reply = await assistantReply({ turn, view: heard });

    const result = await store.locked<TurnResult>({
      callId: turn.callId,
      run: async (row) => {
        const handled = answeredBefore({ turn, row });
        if (handled) return { result: handled };
        const view = await readCall();
        if (!view) return { result: { kind: "unknown" } };

        const at = now().toISOString();
        const events = eventsOfTurn({ turn, at, reply });
        const next = interpretCall({
          flow: view.flow,
          state: view.state,
          event: events.interpret,
          nodes: host.flowNodes,
        });
        const nextTurn = row.turn + 1;
        const commands = next.commands.length > 0 ? next.commands : undefined;
        if (!commands)
          logger.warn(
            `[voice-twilio] Call ${turn.callId}: event ${events.report.type} changed nothing`,
          );
        const body = commands
          ? renderTwiml({
              commands,
              flow: view.flow,
              voice: config.sayVoice,
              actionUrl: ({ stepId }) =>
                webhookUrl({
                  config,
                  hooksPath: WEBHOOK_PATH,
                  path: "gather",
                  query: {
                    callId: turn.callId,
                    turn: String(nextTurn),
                    step: stepId,
                  },
                }),
            })
          : hangupTwiml();
        const stored = await reportAnswer({
          report: () =>
            host.reportEvent({
              providerId: TWILIO_PROVIDER_ID,
              event: events.report,
            }),
          onFailure: (error) =>
            logger.warn(
              `[voice-twilio] Call ${turn.callId}: reporting ${events.report.type} failed: ${extractErrorMessage(error)}`,
            ),
        });
        const isAnswer =
          events.report.type === "digits" || events.report.type === "speech";
        if (!stored) {
          if (!isAnswer)
            throw new Error(`Reporting ${events.report.type} failed`);
          // Never the confirmation for an answer that was not stored. The turn
          // stays open, so a repeated request tries again.
          return {
            result: {
              kind: "twiml",
              body: renderTwiml({
                commands: [
                  { type: "say", text: ANSWER_NOT_RECORDED_TEXT },
                  { type: "hangup" },
                ],
                flow: view.flow,
                voice: config.sayVoice,
                actionUrl: () => "",
              }),
            },
          };
        }
        return {
          result: { kind: "twiml", body },
          patch: { turn: nextTurn, lastResponse: body },
        };
      },
    });
    return result ?? { kind: "unknown" };
  }

  async function handleStatus({
    callId,
    params,
  }: {
    callId: string;
    params: Record<string, Param>;
  }): Promise<boolean> {
    const status = first({ value: params.CallStatus }) ?? "";
    const eventType = eventTypeOfStatus({ status });
    const sequence = first({ value: params.SequenceNumber }) ?? "";
    const key = `${status}:${sequence}`;
    const known = await store.locked<boolean>({
      callId,
      run: async (row) => {
        if (row.seenStatuses.includes(key)) return { result: true };
        if (eventType) {
          const detail = first({ value: params.ErrorMessage });
          const base = { callId, at: now().toISOString() };
          await host.reportEvent({
            providerId: TWILIO_PROVIDER_ID,
            event:
              eventType === "failed"
                ? {
                    ...base,
                    type: eventType,
                    failure: statusFailure({
                      status,
                      sipResponseCode: first({ value: params.SipResponseCode }),
                      errorMessage: detail,
                    }),
                  }
                : {
                    ...base,
                    type: eventType,
                    ...(detail ? { detail: detail.slice(0, 500) } : {}),
                  },
          });
        }
        return {
          result: true,
          patch: { seenStatuses: [...row.seenStatuses, key] },
        };
      },
    });
    return known === true;
  }

  return async function handle(req: Request): Promise<Response> {
    if (req.method !== "POST")
      return text({ status: 405, body: "Method not allowed" });
    const url = new URL(req.url);
    const route = url.pathname.split(`${WEBHOOK_PATH}/`)[1];
    if (route !== "twiml" && route !== "gather" && route !== "status") {
      return text({ status: 404, body: "Not found" });
    }
    try {
      const raw = await readBody({ req });
      if (raw === undefined)
        return text({ status: 413, body: "Request too large" });
      const config = await loadConfig();
      if (!config)
        return text({ status: 503, body: "Twilio is not configured" });

      // Verify first: nothing about the call is revealed to an unsigned request.
      const params = parseFormParams({ body: raw });
      const publicUrl = `${trimTrailingSlashes({ value: config.publicBaseUrl })}${url.pathname}${url.search}`;
      const valid = validateTwilioSignature({
        authToken: config.authToken,
        signature: req.headers.get("x-twilio-signature"),
        url: publicUrl,
        params,
      });
      if (!valid) return text({ status: 403, body: "Invalid signature" });
      const account = first({ value: params.AccountSid });
      if (account !== undefined && account !== config.accountSid) {
        return text({ status: 403, body: "Wrong account" });
      }

      const callId = url.searchParams.get("callId") ?? "";
      if (callId === "" || callId.length > 64)
        return text({ status: 400, body: "Missing call" });

      if (route === "status") {
        const known = await handleStatus({ callId, params });
        return known
          ? new Response(null, { status: 204 })
          : text({ status: 404, body: "Unknown call" });
      }

      const turnNumber = Number(url.searchParams.get("turn"));
      if (!Number.isInteger(turnNumber) || turnNumber < 0)
        return text({ status: 400, body: "Bad turn" });
      const outcome = await handleTurn({
        config,
        turn: {
          kind: route,
          callId,
          turn: turnNumber,
          stepId: url.searchParams.get("step") ?? undefined,
          timedOut: url.searchParams.get("timeout") === "1",
          params,
        },
      });
      switch (outcome.kind) {
        case "twiml": {
          return twiml({ body: outcome.body });
        }
        case "unknown": {
          return text({ status: 404, body: "Unknown call" });
        }
        case "stale": {
          return text({ status: 410, body: "This turn was already handled" });
        }
        case "ahead": {
          return text({ status: 400, body: "Unexpected turn" });
        }
      }
    } catch (error) {
      logger.warn(
        `[voice-twilio] Webhook ${route} failed: ${extractErrorMessage(error)}`,
      );
      return text({ status: 500, body: "Webhook failed" });
    }
  };
}
