/**
 * What a call says when it did not understand the caller twice in a row and
 * the step offers keys: it says so and names them, instead of asking openly
 * again on a line that is too noisy to answer.
 */
const MEANINGS = ["acknowledge", "decline", "escalate", "hangup"] as const;
type KeyMeaning = (typeof MEANINGS)[number];

const TEXTS: Record<
  string,
  {
    sentence: (choices: string) => string;
    choice: (args: { key: string; meaning: KeyMeaning }) => string;
    or: string;
  }
> = {
  en: {
    sentence: (choices) =>
      `It's a bit noisy on the line. Please press ${choices}.`,
    choice: ({ key, meaning }) =>
      `${key} to ${{ acknowledge: "acknowledge", decline: "decline", escalate: "escalate", hangup: "hang up" }[meaning]}`,
    or: "or",
  },
  de: {
    sentence: (choices) =>
      `Ich verstehe Sie gerade schlecht. Drücken Sie bitte ${choices}.`,
    choice: ({ key, meaning }) =>
      `die ${key} zum ${{ acknowledge: "Übernehmen", decline: "Ablehnen", escalate: "Weitergeben", hangup: "Auflegen" }[meaning]}`,
    or: "oder",
  },
};

/**
 * The sentence for a step with these `keys` (each with the outcome of the step
 * it leads to), or undefined while the call should go on as usual: this is the
 * first failure, or no key has an outcome that can be said. `unanswered` counts
 * the failures in a row before this one.
 */
export function noisyLineText({
  locale,
  keys,
  unanswered,
}: {
  locale: string;
  keys: ReadonlyArray<{ key: string; outcome: string | undefined }>;
  unanswered: number;
}): string | undefined {
  if (unanswered % 2 !== 1) return undefined;
  const texts = TEXTS[locale.split("-")[0] ?? ""];
  if (!texts) return undefined;
  const choices = keys.flatMap(({ key, outcome }) => {
    const meaning = MEANINGS.find((known) => known === outcome);
    return meaning ? [texts.choice({ key, meaning })] : [];
  });
  const last = choices.pop();
  if (last === undefined) return undefined;
  return texts.sentence(
    choices.length === 0 ? last : `${choices.join(", ")} ${texts.or} ${last}`,
  );
}
