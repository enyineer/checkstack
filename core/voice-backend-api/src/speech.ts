import { matchSpeech, type SpeechReply } from "@checkstack/voice-common";
import type { CallResponder, SpeechTranscriber } from "./index";

/** The part of a compiled listen step the speech helper reads (a compiled listen node satisfies it). */
export interface ListenStepView {
  id: string;
  mode?: string;
  speech: Parameters<typeof matchSpeech>[0]["rules"];
}

/**
 * What a provider that records and transcribes the caller's answer does with
 * the transcript, in one place so every such provider decides the same way:
 * the cheap phrase matcher first (the common answers need no AI call), then,
 * only in `assistant` mode, the call assistant. Returns the reply to put in the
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
}: {
  step: ListenStepView;
  text: string;
  confidence: number;
  responder: CallResponder | undefined;
}): Promise<SpeechReply | undefined> {
  if (step.mode !== "assistant" || responder === undefined) return undefined;
  if (text.trim() === "") return undefined;
  if (matchSpeech({ text, confidence, rules: step.speech })) return undefined;
  try {
    return await responder.respond({ stepId: step.id, transcript: text });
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
