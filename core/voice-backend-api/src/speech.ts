import { matchSpeech, type SpeechReply } from "@checkstack/voice-common";
import type { CallResponder, SpeechTranscriber } from "./index";

/** The part of a compiled listen step the speech helper reads (a compiled listen node satisfies it). */
export interface ListenStepView {
  id: string;
  mode?: string;
  speech: Parameters<typeof matchSpeech>[0]["rules"];
}

/**
 * Most words beside a phrase for it to count without asking the assistant:
 * "okay, I'm on it now" is plain, a longer answer may say something else too.
 */
const MAX_WORDS_BESIDE_PHRASE = 4;

/**
 * The intent an answer plainly states, so the assistant is not asked. Undefined
 * for an answer that says more: what else was said may change its meaning.
 */
export function plainAnswer({
  text,
  confidence,
  step,
}: {
  text: string;
  confidence: number;
  step: ListenStepView;
}): ReturnType<typeof matchSpeech> {
  return matchSpeech({
    text,
    confidence,
    rules: step.speech,
    maxOtherWords: MAX_WORDS_BESIDE_PHRASE,
  });
}

/**
 * What a provider that records and transcribes the caller's answer does with
 * the transcript, in one place so every such provider decides the same way:
 * the cheap phrase matcher first (the common short answers need no AI call),
 * then, only in `assistant` mode, the call assistant. When the assistant cannot
 * answer, a phrase in a longer answer still counts. Returns the reply to put in the
 * `speech` event, or undefined when the phrase matcher handles it (or nothing
 * should).
 *
 * The in-process run and the platform replaying the events through the same
 * interpreter reach the same state because both see the same `reply`.
 */
export async function understandSpeech({
  step,
  text,
  confidence,
  responder,
  matchText = text,
  signal,
}: {
  step: ListenStepView;
  text: string;
  confidence: number;
  responder: CallResponder | undefined;
  /** The part phrases are matched against (the latest part of a joined turn). */
  matchText?: string;
  /** Aborted when the caller goes on: the reply is not wanted anymore. */
  signal?: AbortSignal;
}): Promise<SpeechReply | undefined> {
  if (step.mode !== "assistant" || responder === undefined) return undefined;
  if (text.trim() === "") return undefined;
  if (plainAnswer({ text: matchText, confidence, step })) return undefined;
  try {
    const reply = await responder.respond({
      stepId: step.id,
      transcript: text,
      ...(signal ? { signal } : {}),
    });
    return reply?.kind === "unanswered" &&
      matchSpeech({ text: matchText, confidence, rules: step.speech })
      ? undefined
      : reply;
  } catch {
    return undefined;
  }
}

/** A transcriber with no engine: every answer is "not heard". For tests and providers without speech. */
export const noSpeechTranscriber: SpeechTranscriber = {
  available: async () => false,
  transcribe: async (): Promise<undefined> => {},
};

/** A responder with no assistant: nothing is ever added to a transcript. */
export const noCallResponder: CallResponder = {
  respond: async (): Promise<undefined> => {},
};

/** Most words and names handed to a speech engine as recognition hints. */
const MAX_RECOGNITION_HINTS = 40;
/** Variables whose value is a name somebody may say back. */
const NAME_VARIABLES = [
  "system.name",
  "team.name",
  "problem.title",
  "instance.name",
];

/** The words of `texts` a recognizer is likely to get wrong: names and long words. */
function distinctiveWords(texts: readonly string[]): string[] {
  const names: string[] = [];
  const starters: string[] = [];
  const long: string[] = [];
  // Newest first: what was just said is what gets asked about.
  for (const text of texts.toReversed()) {
    for (const match of text.matchAll(/[\p{L}][\p{L}\p{N}'-]{2,}/gu)) {
      const word = match[0];
      const before = text.slice(0, match.index).trimEnd();
      const startsSentence = before === "" || /[.!?:]$/.test(before);
      const capital = /\p{Lu}/u.test(word);
      if (capital && !startsSentence) names.push(word);
      // "Jellyfin fails ...": a name may open the sentence.
      else if (capital && word.length >= 4) starters.push(word);
      else if (word.length >= 7) long.push(word);
    }
  }
  return [...names, ...starters, ...long];
}

/**
 * What a speech engine is told to expect for one spoken answer: the names of
 * this call, the step's own phrases and the distinctive words of what the call
 * just said, so "Jellyfin" is not heard as "Jellifen". Most useful first and
 * bounded, because an engine only takes a short prompt.
 */
export function recognitionHints({
  phrases,
  variables = {},
  spoken = [],
}: {
  phrases: readonly string[];
  variables?: Record<string, string>;
  /** What the call said so far, oldest first. */
  spoken?: readonly string[];
}): string[] {
  const names = NAME_VARIABLES.map((name) => variables[name] ?? "").filter(
    (value) => value !== "",
  );
  const hints = [...names, ...phrases, ...distinctiveWords(spoken.slice(-4))];
  const seen = new Set<string>();
  return hints
    .filter((hint) => {
      const key = hint.trim().toLowerCase();
      if (key === "" || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_RECOGNITION_HINTS);
}
