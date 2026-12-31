import type {
  CallFillerPhrase,
  CallFillers,
  TtsResult,
  TtsSynthesizer,
} from "@checkstack/voice-backend-api";
import {
  fillerPhrases,
  type FillerPhrases,
  type FlowLanguage,
  type PreviewFillerPhrasesResult,
} from "@checkstack/voice-common";
import { wavFromPcm16 } from "./tts/wav";

/**
 * The phrases one call may say. Where the platform speaks (`ready` is given) a
 * phrase counts only when its audio is complete: a filler must never itself be
 * a wait. A list of one would repeat itself, so it is left out.
 */
export function callFillers({
  phrases,
  ready,
}: {
  phrases: FillerPhrases;
  ready?: (args: { text: string }) => TtsResult | undefined;
}): CallFillers | undefined {
  const usable = (texts: readonly string[]): CallFillerPhrase[] => {
    const list = texts.flatMap((text) => {
      if (!ready) return [{ text }];
      const audio = ready({ text });
      return audio ? [{ text, audio }] : [];
    });
    return list.length > 1 ? list : [];
  };
  const first = usable(phrases.first);
  return first.length === 0
    ? undefined
    : { first, longer: usable(phrases.longer) };
}

/** Silence between two phrases of the preview. */
const PREVIEW_GAP_MS = 700;

/**
 * Every phrase of a language one after the other, from the same speech (and so
 * the same stored audio) a call uses. `undefined`: the language has no phrases.
 */
export async function previewFillers({
  tts,
  language,
}: {
  tts: Pick<TtsSynthesizer, "synthesize">;
  language: FlowLanguage;
}): Promise<PreviewFillerPhrasesResult | undefined> {
  const phrases = fillerPhrases({ locale: language });
  if (!phrases) return;
  const texts = [...phrases.first, ...phrases.longer];
  const gap = new Uint8Array(PREVIEW_GAP_MS * 16);
  const parts: Uint8Array[] = [];
  for (const text of texts) {
    const spoken = await tts.synthesize({ text, locale: language });
    if (spoken.format !== "pcm_s16le_8k") {
      throw new Error("The voice returned audio the preview cannot play.");
    }
    parts.push(spoken.audio, gap);
  }
  const pcm = new Uint8Array(
    parts.reduce((sum, part) => sum + part.byteLength, 0),
  );
  let offset = 0;
  for (const part of parts) {
    pcm.set(part, offset);
    offset += part.byteLength;
  }
  return {
    phrases: texts,
    audioBase64: Buffer.from(
      wavFromPcm16({ pcm, sampleRate: 8000 }),
    ).toString("base64"),
    mimeType: "audio/wav",
  };
}
