/**
 * What a call says when it did not understand the caller twice in a row and
 * the step offers keys: it says so and names them, instead of asking openly
 * again on a line that is too noisy to answer.
 */
import type { CompiledCallFlow } from "./call-flow";

type KeyMeaning = "acknowledge" | "decline" | "escalate" | "hangup";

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
 * The sentence for the step `stepId`, or undefined while the call should go on
 * as usual: this is the first failure, or no key of the step has a meaning
 * that can be said. `unanswered` counts the failures in a row before this one.
 */
export function noisyLineText({
  flow,
  stepId,
  unanswered,
}: {
  flow: CompiledCallFlow;
  stepId: string;
  unanswered: number;
}): string | undefined {
  if (unanswered % 2 !== 1) return undefined;
  const texts = TEXTS[flow.locale.split("-")[0] ?? ""];
  const step = flow.nodes.find((node) => node.id === stepId);
  if (!texts || !step || !("keys" in step) || !Array.isArray(step.keys)) {
    return undefined;
  }
  const choices = step.keys.flatMap((key: unknown) => {
    if (typeof key !== "string") return [];
    const target = flow.nodes.find((node) => node.id === step.routes[key]);
    if (!target) return [];
    let meaning: KeyMeaning | undefined;
    if (target.type === "voice.hangup") meaning = "hangup";
    else if ("action" in target) {
      meaning = (["acknowledge", "decline", "escalate"] as const).find(
        (action) => action === target.action,
      );
    }
    return meaning ? [texts.choice({ key, meaning })] : [];
  });
  const last = choices.pop();
  if (last === undefined) return undefined;
  return texts.sentence(
    choices.length === 0 ? last : `${choices.join(", ")} ${texts.or} ${last}`,
  );
}
