/**
 * One turn of the caller, from the end of their first words to the first word
 * of the answer. Until then they may go on: the call stops what it was about to
 * say, and once the new words are recognized the running request is stopped and
 * asked again with everything, as ONE turn. Nothing is reported to the platform
 * (and no action carried out) before the turn is over, so a reply that is taken
 * back never happened.
 */
import {
  ACTION_QUIET_MS,
  HOLD_AFTER_VOICE_MS,
  MAX_TURN_JOINS,
  type HeardKind,
  type SpeechReply,
} from "@checkstack/voice-common";
import type { Judged } from "./barge-in";
import type { OverhearArgs, Overhearing, Utterance } from "./ear";
import type { Thinking } from "./outbound-call";

export interface Part {
  text: string;
  confidence: number;
}

export interface Reply {
  reply: SpeechReply | undefined;
}

export interface TurnResult<R extends Reply> {
  /** Everything the caller said in this turn, in order. */
  text: string;
  confidence: number;
  /** The latest part: what phrases are matched against after a join. */
  matchText: string;
  continued: number;
  stoppedRequests: number;
  result: R;
}

export type TurnEnd<R extends Reply> =
  | ({ kind: "answer" } & TurnResult<R>)
  | { kind: "digits"; digits: string }
  | { kind: "hangup" };

const join = (parts: readonly Part[]): Part & { matchText: string } => {
  const said = parts.filter((part) => part.text.trim() !== "");
  return {
    text: said.map((part) => part.text.trim()).join(" "),
    confidence:
      said.length === 0 ? 0 : Math.min(...said.map((part) => part.confidence)),
    matchText: said.at(-1)?.text.trim() ?? "",
  };
};

/**
 * A finished answer waits this long for somebody making a sound without a
 * single word: a car or a television must not hold it back.
 */
export const SOUND_WITHOUT_WORDS_MS = 1500;

const endedBy = (
  by: Awaited<Thinking["interrupted"]>,
): Exclude<TurnEnd<never>, { kind: "answer" }> =>
  by.reason === "hangup"
    ? { kind: "hangup" }
    : { kind: "digits", digits: by.digits };

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function awaitReply<R extends Reply>({
  thinking,
  first,
  firstMs,
  maxMs,
  lastHeardAt,
  overhear,
  listen,
  judge,
  onFalse,
  mayHold,
  work,
  actionQuietMs = ACTION_QUIET_MS,
  soundWithoutWordsMs = SOUND_WITHOUT_WORDS_MS,
  now = () => performance.now(),
}: {
  thinking: Thinking;
  /** The transcript of what ended the listen. */
  first: Promise<Part>;
  /** How long the caller spoke in it. */
  firstMs: number;
  /** Longest a turn may be in all: the step's speaking time. */
  maxMs: number;
  /** When the caller was last heard. */
  lastHeardAt: number;
  /** Listen while waiting; absent: the caller cannot go on. */
  overhear: ((args: OverhearArgs) => Overhearing) | undefined;
  listen: () => Omit<OverhearArgs, "onVoice" | "voiceMs" | "maxMs">;
  judge: (utterance: Utterance) => Promise<Judged>;
  onFalse: (args: { kind: HeardKind; level: number }) => void;
  /** False once voice may no longer stop what the call plays. */
  mayHold: () => boolean;
  /** Decide what to say to `text`; `asked` is told when the assistant is. */
  work: (args: {
    part: Part;
    matchText: string;
    signal: AbortSignal;
    asked: () => void;
  }) => Promise<R>;
  actionQuietMs?: number;
  /** Tuning (tests). */
  soundWithoutWordsMs?: number;
  now?: () => number;
}): Promise<TurnEnd<R>> {
  const parts: Part[] = [];
  let spokenMs = firstMs;
  let heardAt = lastHeardAt;
  let continued = 0;
  let stoppedRequests = 0;
  let pendingFirst: Promise<void> | undefined = first.then((part) => {
    parts.unshift(part);
  });
  let hearing: Overhearing | undefined;
  const streams = listen().openStream !== undefined;
  const hear = () => {
    hearing = undefined;
    if (!overhear || continued >= MAX_TURN_JOINS || spokenMs >= maxMs) return;
    hearing = overhear({
      ...listen(),
      voiceMs: HOLD_AFTER_VOICE_MS,
      maxMs: maxMs - spokenMs,
      onVoice: () => {
        if (mayHold()) thinking.hold();
      },
    });
  };

  const start = () => {
    const controller = new AbortController();
    let assistantAsked = false;
    const done = (async () => {
      await pendingFirst;
      pendingFirst = undefined;
      const joined = join(parts);
      const result = await work({
        part: { text: joined.text, confidence: joined.confidence },
        matchText: joined.matchText,
        signal: controller.signal,
        asked: () => (assistantAsked = true),
      });
      // What acts on the alert waits until the turn is really over.
      const acts =
        result.reply === undefined || result.reply.kind === "intent";
      if (acts && overhear) {
        await sleep(Math.max(0, heardAt + actionQuietMs - now()));
      }
      return { kind: "done" as const, joined, result };
    })();
    return {
      done,
      stop: () => {
        controller.abort();
        done.catch(() => {});
        if (assistantAsked) stoppedRequests++;
      },
    };
  };

  hear();
  let running = start();
  const interrupted = thinking.interrupted.then((by) => ({
    kind: "interrupted" as const,
    by,
  }));
  try {
    for (;;) {
      const current: Overhearing | undefined = hearing;
      const next = await Promise.race([
        running.done,
        interrupted,
        ...(current
          ? [
              current.done.then((utterance) => ({
                kind: "heard" as const,
                utterance,
              })),
            ]
          : []),
      ]);
      if (next.kind === "interrupted") {
        running.stop();
        return endedBy(next.by);
      }
      let utterance = next.kind === "heard" ? next.utterance : undefined;
      if (next.kind === "done") {
        // Somebody is making a sound: the answer waits until it is known.
        if (!current?.active) {
          return {
            kind: "answer",
            ...next.joined,
            continued,
            stoppedRequests,
            result: next.result,
          };
        }
        const wordless = await Promise.race([
          current.done.then(() => false),
          interrupted.then(() => false),
          // Only an engine that streams can tell this early there are no words.
          ...(streams
            ? [
                sleep(soundWithoutWordsMs).then(
                  () => current.partial.trim() === "",
                ),
              ]
            : []),
        ]);
        if (wordless) {
          current.cancel();
          hearing = undefined;
          onFalse({ kind: "nothing", level: 0 });
          thinking.resume();
          continue;
        }
        const finished = await Promise.race([current.done, interrupted]);
        if (finished && "by" in finished) return endedBy(finished.by);
        utterance = finished;
        if (!utterance) {
          hearing = undefined;
          continue;
        }
      }
      if (!utterance) {
        hearing = undefined;
        continue;
      }
      const judged = await judge(utterance);
      if (judged.kind === "speech") {
        running.stop();
        continued++;
        spokenMs += utterance.ms;
        heardAt = now() - 1000;
        parts.push({ text: judged.text, confidence: judged.confidence });
        thinking.resume();
        hear();
        running = start();
        continue;
      }
      if (judged.kind !== "backchannel")
        onFalse({ kind: judged.kind, level: utterance.level });
      thinking.resume();
      hear();
    }
  } finally {
    hearing?.cancel();
  }
}
