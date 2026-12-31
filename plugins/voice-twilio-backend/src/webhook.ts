import { extractErrorMessage } from "@checkstack/common";
import {
  ANSWER_NOT_RECORDED_TEXT,
  interpretCall,
  reportAnswer,
  understandSpeech,
  type VoiceProviderHost,
} from "@checkstack/voice-backend-api";
import {
  DEFAULT_ASSISTANT_BUDGET_SECONDS,
  fillerAt,
  isCompiledListenNode,
  LONGER_FILLER_AFTER_MS,
  matchSpeech,
  phoneWav,
  shortenedPcm,
  thinkingSoundPcm,
  type CallEvent,
  type CompiledListenNode,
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
import type { PendingAnswer, TwilioCallRow } from "./schema";
import type { TwilioCallStore } from "./store";
import { hangupTwiml, renderTwiml, thinkingTwiml } from "./twiml";

/** Twilio webhook bodies are a few hundred bytes; refuse anything near this before verifying it. */
export const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;

/**
 * Longest a webhook waits for the assistant. Twilio gives up after 15 seconds
 * and ends the call, so with the thinking sound off (the answer is then worked
 * out inside the webhook) a step's longer assistant time cannot apply.
 */
export const ASSISTANT_LIMIT_MS = 10_000;

/** An answer ready this soon is spoken straight away, without the sound. */
export const QUICK_ANSWER_MS = 500;
/** Past the step's assistant time and this, a pending answer is given up (its pod may be gone). */
const PENDING_GRACE_MS = 3000;
/** Silence before the sound, so it does not follow the caller's last word at once. */
const SOUND_LEAD_MS = 300;
/** Twilio plays a clip to its end, and a finished answer waits for that, so a round is short. */
const SOUND_ROUND_MS = 2000;
const SOUND_FADE_MS = 700;

/** About how long Twilio takes to say a short phrase. */
const PHRASE_SPOKEN_MS = 1500;

/** What Twilio plays while waiting: a short silence and one round of the sound. */
export async function thinkingWav(): Promise<Uint8Array> {
  const sound = shortenedPcm({
    pcm: await thinkingSoundPcm(),
    ms: SOUND_ROUND_MS,
    fadeMs: SOUND_FADE_MS,
  });
  const lead = SOUND_LEAD_MS * 16;
  const pcm = new Uint8Array(lead + sound.byteLength);
  pcm.set(sound, lead);
  return phoneWav({ pcm });
}

export interface WebhookLogger {
  warn(message: string): void;
  debug(message: string): void;
}

export interface WebhookHandlerDeps {
  store: TwilioCallStore;
  host: Pick<
    VoiceProviderHost,
    | "getCall"
    | "reportEvent"
    | "respond"
    | "resolveConfig"
    | "flowNodes"
    | "thinkingSound"
    | "fillerPhrases"
    | "bargeIn"
  >;
  logger: WebhookLogger;
  now?: () => Date;
  assistantLimitMs?: number;
  quickAnswerMs?: number;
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
  /** `wait`: asking again for an answer that was still being worked out. */
  kind: "twiml" | "gather" | "wait";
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
  answerMs,
}: {
  turn: Turn;
  answerMs?: number;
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
        ...(answerMs === undefined ? {} : { timing: { answerMs } }),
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

/** The result of `work`, or nothing when it takes longer than the limit. */
async function withinLimit<T>({
  work,
  limitMs,
}: {
  work: Promise<T>;
  limitMs: number;
}): Promise<{ value: T } | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), limitMs);
  });
  try {
    const first = await Promise.race([
      work.then((value) => ({ value })),
      limit,
    ]);
    return first === "late" ? undefined : first;
  } finally {
    clearTimeout(timer);
  }
}

/** The assistant step a spoken answer goes to, when it is one the assistant has to decide. */
function assistantStep({
  turn,
  flow,
}: {
  turn: Turn;
  flow: CompiledCallFlow;
}):
  { step: CompiledListenNode; heard: string; confidence: number } | undefined {
  const speech = first({ value: turn.params.SpeechResult });
  if (
    turn.kind !== "gather" ||
    turn.timedOut ||
    !speech?.trim() ||
    first({ value: turn.params.Digits })
  )
    return undefined;
  const step = flow.nodes.find((candidate) => candidate.id === turn.stepId);
  if (!isCompiledListenNode(step) || step.mode !== "assistant")
    return undefined;
  const confidence = Math.min(
    1,
    Math.max(0, Number(first({ value: turn.params.Confidence }) ?? 0) || 0),
  );
  return { step, heard: speech.slice(0, 2000), confidence };
}

function waiting({
  config,
  callId,
  turn,
  stepId,
  sound,
  phrase,
}: {
  config: TwilioConfig;
  callId: string;
  turn: number;
  stepId: string;
  sound: boolean;
  phrase?: { text: string; locale: string };
}): TurnResult {
  const url = (
    path: "gather" | "wait" | "thinking.wav",
    query: Record<string, string>,
  ) => webhookUrl({ config, hooksPath: WEBHOOK_PATH, path, query });
  const query = { callId, turn: String(turn), step: stepId };
  return {
    kind: "twiml",
    body: thinkingTwiml({
      ...(sound ? { soundUrl: url("thinking.wav", {}) } : {}),
      ...(phrase ? { phrase: { ...phrase, voice: config.sayVoice } } : {}),
      keyUrl: url("gather", query),
      waitUrl: url("wait", query),
    }),
  };
}

/**
 * The webhook endpoints Twilio calls, mounted at `/api/voice-twilio/hooks`:
 *
 * - `POST twiml?callId&turn=0`: the call was answered; returns the first TwiML.
 * - `POST gather?callId&turn=N&step`: a `<Gather>` finished (digits, speech, or
 *   nothing); returns the next TwiML.
 * - `POST wait?callId&turn=N&step`: is the spoken answer of turn N worked out?
 *   Until it is, the caller hears another round of the thinking sound.
 * - `GET thinking.wav`: that sound.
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
  quickAnswerMs = QUICK_ANSWER_MS,
}: WebhookHandlerDeps) {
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
   * The assistant's decision for a spoken answer. Twilio recognized the words
   * itself; the platform only decides what they mean (and never transcribes
   * again). The step's own phrases are matched FIRST, exactly as for every
   * provider (`understandSpeech`): a plain "yes" costs no AI request.
   * `limitMs` bounds a decision made inside a webhook.
   */
  async function decide({
    callId,
    step,
    heard,
    confidence,
    limitMs,
  }: {
    callId: string;
    step: CompiledListenNode;
    heard: string;
    confidence: number;
    limitMs?: number;
  }): Promise<SpeechReply | undefined> {
    return understandSpeech({
      step,
      text: heard,
      confidence,
      responder: {
        respond: async ({ stepId, transcript }) => {
          try {
            const work = host.respond({
              providerId: TWILIO_PROVIDER_ID,
              callId,
              stepId,
              transcript,
            });
            if (limitMs === undefined) return await work;
            const done = await withinLimit({ work, limitMs });
            return done ? done.value : { kind: "unanswered", reason: "budget" };
          } catch (error) {
            logger.warn(
              `[voice-twilio] Call ${callId}: the assistant failed: ${extractErrorMessage(error)}`,
            );
            return { kind: "unanswered", reason: "connection" };
          }
        },
      },
    });
  }

  /**
   * Work the answer out beside the webhooks: it is stored on the call row, so
   * whichever pod gets the next request can speak it.
   */
  async function startAnswer({
    callId,
    turn,
    step,
    heard,
    confidence,
  }: {
    callId: string;
    turn: number;
    step: CompiledListenNode;
    heard: string;
    confidence: number;
  }): Promise<void> {
    const started = now().getTime();
    const reply = await decide({ callId, step, heard, confidence });
    const answerMs = Math.max(0, now().getTime() - started);
    await store.locked({
      callId,
      run: async (row) => ({
        result: true,
        ...(row.pending?.turn === turn && !row.pending.answer
          ? {
              patch: {
                pending: {
                  ...row.pending,
                  answer: { ...(reply ? { reply } : {}), answerMs },
                },
              },
            }
          : {}),
      }),
    });
  }

  /**
   * The next phrase of the wait for turn `turn`, counted on the call row: the
   * first one once, the longer one once and only after it. Nothing when the
   * answer is there meanwhile.
   */
  async function claimPhrase({
    callId,
    turn,
    longer,
  }: {
    callId: string;
    turn: number;
    longer: boolean;
  }): Promise<string | undefined> {
    const phrases = await host.fillerPhrases({
      providerId: TWILIO_PROVIDER_ID,
      callId,
    });
    if (!phrases) return;
    const list = longer ? "longer" : "first";
    return store.locked<string | undefined>({
      callId,
      run: async (row) => {
        const pending = row.pending;
        const due =
          pending?.turn === turn &&
          !pending.answer &&
          (longer ? pending.filler?.longer === false : !pending.filler);
        const text = due
          ? fillerAt({
              phrases: phrases[list],
              callId,
              said: row.fillers[list],
            })
          : undefined;
        if (!pending || text === undefined) return { result: undefined };
        return {
          result: text,
          patch: {
            fillers: { ...row.fillers, [list]: row.fillers[list] + 1 },
            pending: {
              ...pending,
              filler: { saidAt: now().toISOString(), longer },
            },
          },
        };
      },
    });
  }

  /** The stored answer turned back into the spoken-answer turn it belongs to, once there is one. */
  function settledTurn({
    turn,
    pending,
    step,
  }: {
    turn: Turn;
    pending: PendingAnswer;
    step: CompiledListenNode | undefined;
  }):
    | { turn: Turn; reply: SpeechReply | undefined; answerMs: number }
    | undefined {
    const waited = now().getTime() - Date.parse(pending.startedAt);
    const limit =
      (step?.assistantSeconds ?? DEFAULT_ASSISTANT_BUDGET_SECONDS) * 1000 +
      PENDING_GRACE_MS;
    if (!pending.answer && waited < limit) return undefined;
    return {
      turn: {
        ...turn,
        kind: "gather",
        params: {
          SpeechResult: pending.transcript,
          Confidence: String(pending.confidence),
        },
      },
      reply: pending.answer
        ? pending.answer.reply
        : { kind: "unanswered", reason: "budget" },
      answerMs: pending.answer?.answerMs ?? waited,
    };
  }

  /**
   * What a turn that carries (or waits for) a spoken answer is answered with
   * before it can be applied: the thinking sound while the assistant works.
   */
  async function beforeApply({
    turn,
    config,
    row,
    flow,
  }: {
    turn: Turn;
    config: TwilioConfig;
    row: TwilioCallRow;
    flow: CompiledCallFlow;
  }): Promise<
    | { kind: "respond"; result: TurnResult }
    | { kind: "apply"; turn: Turn; reply?: SpeechReply; answerMs?: number }
  > {
    const pending = row.pending?.turn === turn.turn ? row.pending : undefined;
    const keyed = Boolean(first({ value: turn.params.Digits }));
    if (pending && !keyed) {
      const step = flow.nodes.find((node) => node.id === pending.stepId);
      const settled = settledTurn({
        turn,
        pending,
        step: isCompiledListenNode(step) ? step : undefined,
      });
      if (settled) return { kind: "apply", ...settled };
      // Still missing long after the first phrase ended: one more.
      const late =
        turn.kind === "wait" &&
        pending.filler?.longer === false &&
        now().getTime() - Date.parse(pending.filler.saidAt) >=
          PHRASE_SPOKEN_MS + LONGER_FILLER_AFTER_MS;
      const phrase = late
        ? await claimPhrase({
            callId: turn.callId,
            turn: turn.turn,
            longer: true,
          })
        : undefined;
      return {
        kind: "respond",
        result: waiting({
          config,
          callId: turn.callId,
          turn: turn.turn,
          stepId: pending.stepId,
          sound: await host.thinkingSound(),
          ...(phrase
            ? { phrase: { text: phrase, locale: flow.locale } }
            : {}),
        }),
      };
    }
    // Asked for an answer nobody is working on: the step is asked again.
    if (turn.kind === "wait")
      return {
        kind: "apply",
        turn: { ...turn, kind: "gather", timedOut: true },
      };

    const asked = assistantStep({ turn, flow });
    if (!asked) return { kind: "apply", turn };
    const phrase = matchSpeech({
      text: asked.heard,
      confidence: asked.confidence,
      rules: asked.step.speech,
    });
    const sound = !phrase && (await host.thinkingSound());
    const fillers =
      !phrase &&
      (await host.fillerPhrases({
        providerId: TWILIO_PROVIDER_ID,
        callId: turn.callId,
      })) !== undefined;
    // With nothing to play while waiting, the answer is worked out in place.
    if (phrase || (!sound && !fillers)) {
      const started = now().getTime();
      const reply = await decide({
        callId: turn.callId,
        ...asked,
        limitMs: assistantLimitMs,
      });
      return {
        kind: "apply",
        turn,
        reply,
        ...(reply ? { answerMs: Math.max(0, now().getTime() - started) } : {}),
      };
    }

    const claimed = await store.locked<boolean>({
      callId: turn.callId,
      run: async (current) =>
        current.turn !== turn.turn || current.pending?.turn === turn.turn
          ? { result: false }
          : {
              result: true,
              patch: {
                pending: {
                  turn: turn.turn,
                  stepId: asked.step.id,
                  transcript: asked.heard,
                  confidence: asked.confidence,
                  startedAt: now().toISOString(),
                },
              },
            },
    });
    const wait = (said?: string) => ({
      kind: "respond" as const,
      result: waiting({
        config,
        callId: turn.callId,
        turn: turn.turn,
        stepId: asked.step.id,
        sound,
        ...(said ? { phrase: { text: said, locale: flow.locale } } : {}),
      }),
    });
    // A repeated request: the first one is already working on it.
    if (!claimed) return wait();
    const work = startAnswer({
      callId: turn.callId,
      turn: turn.turn,
      ...asked,
    }).catch((error: unknown) =>
      logger.warn(
        `[voice-twilio] Call ${turn.callId}: storing the answer failed: ${extractErrorMessage(error)}`,
      ),
    );
    const delayed = async () =>
      wait(
        await claimPhrase({
          callId: turn.callId,
          turn: turn.turn,
          longer: false,
        }),
      );
    if (!(await withinLimit({ work, limitMs: quickAnswerMs })))
      return delayed();
    const stored = await store.find({ callId: turn.callId });
    const settled =
      stored?.pending?.answer &&
      settledTurn({ turn, pending: stored.pending, step: asked.step });
    return settled ? { kind: "apply", ...settled } : delayed();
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
    const ready = await beforeApply({
      turn,
      config,
      row: before,
      flow: heard.flow,
    });
    if (ready.kind === "respond") return ready.result;
    const applied = ready.turn;

    const result = await store.locked<TurnResult>({
      callId: turn.callId,
      run: async (row) => {
        const handled = answeredBefore({ turn, row });
        if (handled) return { result: handled };
        const view = await readCall();
        if (!view) return { result: { kind: "unknown" } };

        const at = now().toISOString();
        const events = eventsOfTurn({
          turn: applied,
          at,
          reply: ready.reply,
          answerMs: ready.answerMs,
        });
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
        const bargeIn = await host.bargeIn({
          providerId: TWILIO_PROVIDER_ID,
          callId: turn.callId,
        });
        const body = commands
          ? renderTwiml({
              commands,
              bargeIn,
              pickedUp: turn.turn === 0,
              flow: view.flow,
              voice: config.sayVoice,
              spoken: (next.state.history ?? []).map((entry) => entry.text),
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
          patch: { turn: nextTurn, lastResponse: body, pending: null },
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
    const url = new URL(req.url);
    const route = url.pathname.split(`${WEBHOOK_PATH}/`)[1];
    // A fixed, public sound that says nothing about any call.
    if (route === "thinking.wav" && req.method === "GET") {
      return new Response(new Uint8Array(await thinkingWav()), {
        status: 200,
        headers: {
          "content-type": "audio/wav",
          "cache-control": "public, max-age=3600",
        },
      });
    }
    if (req.method !== "POST")
      return text({ status: 405, body: "Method not allowed" });
    if (
      route !== "twiml" &&
      route !== "gather" &&
      route !== "wait" &&
      route !== "status"
    ) {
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
