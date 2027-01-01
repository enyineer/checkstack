/**
 * The short phrases a call says while the assistant takes a moment. They only
 * ask for time, so they fit a question, a remark, a joke and "please hang up"
 * alike: none says that something is being looked up. About 1 to 1.8 seconds
 * each. Only real words: a voice spells "Mhm" out as letters.
 */

/** A reply not there this long after the caller stopped talking gets a phrase. */
export const FILLER_AFTER_MS = 1800;
/** After the first phrase ended, a reply still missing this long gets one more. */
export const LONGER_FILLER_AFTER_MS = 6000;
/** The pause between a phrase and what follows it. */
export const FILLER_PAUSE_MS = 250;

export interface FillerPhrases<T = string> {
  /** Said when the reply takes a moment. */
  readonly first: readonly T[];
  /** Said once when it still takes much longer. */
  readonly longer: readonly T[];
}

const PHRASES: Record<string, FillerPhrases> = {
  en: {
    first: ["One moment.", "Just a second.", "One moment, please.", "Okay, one moment."],
    longer: ["One more moment, please.", "Just a little longer."],
  },
  de: {
    first: [
      "Einen Moment.",
      "Moment, bitte.",
      "Kleinen Augenblick.",
      "Okay, einen Moment.",
    ],
    longer: ["Einen Moment noch, bitte.", "Noch einen kleinen Augenblick."],
  },
};

/** The phrases of a locale; undefined without a translation. */
export function fillerPhrases({
  locale,
}: {
  locale: string;
}): FillerPhrases | undefined {
  return PHRASES[locale] ?? PHRASES[locale.split("-")[0] ?? ""];
}

/** Every phrase with its language, to be prepared with the other fixed texts. */
export function fillerTexts(): Array<{ text: string; locale: string }> {
  return Object.entries(PHRASES).flatMap(([locale, { first, longer }]) =>
    [...first, ...longer].map((text) => ({ text, locale })),
  );
}

/** A small stable number from a call id (FNV-1a). */
function seedOf(callId: string): number {
  let hash = 0x81_1C_9D_C5;
  for (let index = 0; index < callId.length; index++) {
    hash ^= callId.codePointAt(index) ?? 0;
    hash = Math.imul(hash, 0x01_00_01_93);
  }
  return hash >>> 0;
}

/**
 * The phrase a call says after it has said `said` of this list already: it
 * goes round the list from a place the call id picks, so the same phrase never
 * comes twice in a row (with two or more) and any pod chooses the same.
 */
export function fillerAt<T>({
  phrases,
  callId,
  said,
}: {
  phrases: readonly T[];
  callId: string;
  said: number;
}): T | undefined {
  if (phrases.length === 0) return undefined;
  return phrases[(seedOf(callId) + said) % phrases.length];
}
