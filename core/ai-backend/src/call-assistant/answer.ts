import { tool as aiTool, type Tool } from "ai";
import { z } from "zod";
import type { CallTurnDrop } from "@checkstack/voice-backend-api";
import { REDACTED, scrubContent } from "../chat/scrub-content";
import type {
  CallConversationReply,
  CallNoAnswerReason,
} from "@checkstack/voice-backend-api";
import { findUnfoundedClockTime } from "./instants";
import { isWrongLanguage } from "./languages";
import {
  checkSpeech,
  findClaim,
  findNarration,
  findRefusal,
  isMarkup,
  isNarration,
  mentionsProtocol,
  isWrittenReport,
  readReply,
  toSpokenText,
  type ParsedDecision,
} from "./spoken-text";

/**
 * How a call's model hands over its answer: a tool it calls, instead of text
 * the platform would have to guess at. A model that thinks in plain text first
 * can do so; only the tool's arguments are ever read out or taken as a
 * decision. The tool has no `execute`: it is not a Checkstack tool, costs no
 * tool budget, is in no registry (so chat and MCP never see it) and ends the
 * run.
 */
export const ANSWER_TOOL_NAME = "give_answer";

export function respondAnswerTool({
  allowedActions,
}: {
  allowedActions: readonly string[];
}): Tool {
  const offered = [...allowedActions];
  return aiTool({
    description:
      "Hand over your answer. Call this exactly once, when you are done. Nothing you write outside of it is heard.",
    inputSchema: z.object({
      kind: z
        .enum(
          offered.length > 0
            ? ["action", "speak", "end", "unclear"]
            : ["speak", "end", "unclear"],
        )
        .describe(
          "action: they clearly chose one of the actions themselves. speak: you have something to say. end: they want to hang up or are done. unclear: their words make no sense.",
        ),
      ...(offered.length > 0
        ? {
            action: z
              .enum(offered)
              .optional()
              .describe("The action they chose. Only with kind action."),
          }
        : {}),
      text: z
        .string()
        .optional()
        .describe(
          "Exactly the words to be spoken. With kind speak; with end a short goodbye; with unclear a short question about what they meant.",
        ),
    }),
  });
}

export function composeAnswerTool(): Tool {
  return aiTool({
    description:
      "Hand over the text for the call. Call this exactly once, when you are done. Nothing you write outside of it is heard.",
    inputSchema: z.object({
      text: z.string().describe("Exactly the words to be spoken."),
    }),
  });
}

/** One model request: what it wrote and what it handed over. */
export interface Attempt {
  /** The raw arguments of the answer tool; undefined when it was not called. */
  answer?: unknown;
  text: string;
  finishReason: string | undefined;
}

/**
 * Read leniently: a weak model sends `null` for what it leaves out, and an
 * action outside the enum must be told apart from arguments that are nonsense.
 */
const RespondAnswerSchema = z.object({
  kind: z.enum(["action", "speak", "end", "unclear"]),
  action: z.string().nullish(),
  text: z.string().nullish(),
});
const ComposeAnswerSchema = z.object({ text: z.string().nullish() });

/** Nothing to say, or nothing that may be said: worth asking once more. */
const isWorthAnother = (reason: CallNoAnswerReason | undefined) =>
  reason === "empty" || reason === "unusable";

/** True when the arguments could be read, so no second request is needed. */
export function isUsableAnswer({
  kind,
  answer,
  maxWords,
  locale,
  clockTimesFrom,
}: Speech & {
  kind: "respond" | "compose";
  answer: unknown;
}): boolean {
  const schema = kind === "respond" ? RespondAnswerSchema : ComposeAnswerSchema;
  const parsed = schema.safeParse(answer);
  if (!parsed.success) return false;
  if ("kind" in parsed.data && parsed.data.kind !== "speak") return true;
  const said = speakable({
    text: parsed.data.text ?? "",
    prose: false,
    maxWords,
    locale,
    clockTimesFrom,
  });
  return said.kind !== "none" || !isWorthAnother(said.reason);
}

/** True when the run's text already is a decision in the strict form. */
export function hasStrictLine({ attempt }: { attempt: Attempt }): boolean {
  return attempt.finishReason !== "length" && readReply(attempt).protocol;
}

interface Speech {
  maxWords: number;
  locale: string;
  /**
   * Set while the person's time zone is not known: the call's own words, the
   * only source a clock time may then come from. Absent, clock times are fine.
   */
  clockTimesFrom?: string;
}

/** The clock time in `text` that nothing the call knows supports. */
const unfoundedClockTime = ({
  text,
  clockTimesFrom,
}: Pick<Speech, "clockTimesFrom"> & { text: string }): string | undefined =>
  clockTimesFrom === undefined
    ? undefined
    : findUnfoundedClockTime({ text, given: clockTimesFrom });

/** Whether an answer was good except for a clock time the model made up. */
export function namesUnfoundedClockTime({
  answer,
  clockTimesFrom,
}: Pick<Speech, "clockTimesFrom"> & { answer: unknown }): boolean {
  const text = ComposeAnswerSchema.safeParse(answer).data?.text ?? "";
  return unfoundedClockTime({ text, clockTimesFrom }) !== undefined;
}

/** Which rule dropped a reply, and the part of it that matched. */
export function whyDropped({
  text,
  reason,
  prose,
  locale,
  clockTimesFrom,
}: Omit<Speech, "maxWords"> & {
  text: string;
  reason: CallNoAnswerReason;
  prose: boolean;
}): CallTurnDrop {
  switch (reason) {
    case "claimed-change": {
      return { rule: "claims a change", match: findClaim(text) };
    }
    case "refused": {
      return { rule: "refuses to answer", match: findRefusal(text) };
    }
    case "not-understood": {
      return { rule: "the model said it did not understand the words" };
    }
    case "empty": {
      return { rule: "the reply was empty" };
    }
    case "cut-off": {
      return { rule: "cut off at the output limit" };
    }
    case "action-not-offered": {
      return { rule: "chose an action this step does not offer" };
    }
    case "unusable": {
      const narration = findNarration({ text, prose });
      if (narration !== undefined)
        return {
          rule: "talks about the call instead of answering",
          match: narration,
        };
      if (scrubContent({ text }).text === REDACTED)
        return { rule: "looks like it holds a credential" };
      const clockTime = unfoundedClockTime({ text, clockTimesFrom });
      if (clockTime !== undefined)
        return {
          rule: "names a clock time although the time zone of the person is not known",
          match: clockTime,
        };
      if (isMarkup(text))
        return { rule: "tool-call markup or data instead of words", match: text };
      if (isWrongLanguage({ text, locale }))
        return { rule: "written in another language", match: text };
      if (isWrittenReport({ text }))
        return { rule: "a written report, not a spoken text", match: text };
      if (mentionsProtocol(text))
        return { rule: "mentions the answer protocol", match: text };
      return {
        rule: "no sentence that can be said (one bare word, or only links, ids and markup)",
        match: text,
      };
    }
  }
}

type OnDrop = (drop: CallTurnDrop) => void;

/** A text that passed the checks, made speakable, or why it is not said. */
function speakable({
  text,
  prose,
  maxWords,
  locale,
  clockTimesFrom,
  onDrop,
}: Speech & {
  text: string;
  prose: boolean;
  onDrop?: OnDrop;
}): ParsedDecision {
  const speech = { text, prose, locale, clockTimesFrom };
  const result = judged({ ...speech, maxWords });
  if (result.kind === "none")
    onDrop?.(whyDropped({ ...speech, reason: result.reason }));
  if (result.kind === "speak" && onDrop) {
    const whole = judged({ ...speech, maxWords: Number.POSITIVE_INFINITY });
    if (whole.kind === "speak" && whole.text.length > result.text.length)
      onDrop({
        rule: `longer than ${maxWords} words, so the end was not said`,
        match: whole.text.slice(result.text.length).trim(),
      });
  }
  return result;
}

function judged({
  text,
  prose,
  maxWords,
  locale,
  clockTimesFrom,
}: Speech & { text: string; prose: boolean }): ParsedDecision {
  const checked = checkSpeech({ text });
  if (checked.kind !== "speak") return checked;
  if (
    isNarration({ text, prose }) ||
    isWrongLanguage({ text, locale }) ||
    unfoundedClockTime({ text, clockTimesFrom }) !== undefined
  )
    return { kind: "none", reason: "unusable" };
  const spoken = toSpokenText({ text: checked.text, maxWords, locale });
  return spoken === ""
    ? { kind: "none", reason: "unusable" }
    : { kind: "speak", text: spoken };
}

/** Why a run gave nothing, when no attempt's answer or text says it better. */
function silentReason({
  attempts,
}: {
  attempts: readonly Attempt[];
}): CallNoAnswerReason | undefined {
  if (attempts.some((attempt) => attempt.finishReason === "content-filter"))
    return "refused";
  if (attempts.some((attempt) => attempt.finishReason === "length"))
    return "cut-off";
  return undefined;
}

/** Attempts whose text may be read: not filtered, not cut off. */
const readable = (attempts: readonly Attempt[]) =>
  attempts.filter(
    (attempt) =>
      attempt.finishReason !== "content-filter" &&
      attempt.finishReason !== "length",
  );

/**
 * What a `respond` run decided, in this order: the answer tool, a strict line
 * of text, plain prose that is no narration. Whatever it says, only the step's
 * own actions can be chosen.
 */
export function readRespondAnswer({
  attempts,
  allowedActions,
  maxWords,
  locale,
  clockTimesFrom,
  onDrop,
}: Speech & {
  attempts: readonly Attempt[];
  allowedActions: readonly string[];
  /** Told about every reply that was not said, and why. */
  onDrop?: OnDrop;
}): CallConversationReply {
  const action = (name: string): CallConversationReply => {
    const offered = allowedActions.find((candidate) => candidate === name);
    if (offered) return { kind: "action", action: offered };
    onDrop?.({
      rule: "chose an action this step does not offer",
      match: name,
    });
    return { kind: "none", reason: "action-not-offered" };
  };
  let nothing: CallConversationReply | undefined;
  for (const attempt of attempts) {
    const parsed = RespondAnswerSchema.safeParse(attempt.answer);
    if (!parsed.success) continue;
    if (parsed.data.kind === "unclear") {
      // What it wrote for this is said, and the turn still counts as not understood.
      const asked = speakable({
        text: parsed.data.text ?? "",
        prose: false,
        maxWords,
        locale,
        clockTimesFrom,
      });
      if (asked.kind === "speak")
        return { ...asked, notUnderstood: true };
      onDrop?.({ rule: "the model said it did not understand the words" });
      return { kind: "none", reason: "not-understood" };
    }
    if (parsed.data.kind === "end") {
      // A goodbye that may not be said is left to the call's own.
      const goodbye = speakable({
        text: parsed.data.text ?? "",
        prose: false,
        maxWords,
        locale,
        clockTimesFrom,
      });
      return goodbye.kind === "speak"
        ? { kind: "end", text: goodbye.text }
        : { kind: "end" };
    }
    if (parsed.data.kind === "action") return action(parsed.data.action ?? "");
    const said = speakable({
      text: parsed.data.text ?? "",
      prose: false,
      maxWords,
      locale,
      clockTimesFrom,
      onDrop,
    });
    if (said.kind !== "none" || !isWorthAnother(said.reason)) return said;
    nothing = said;
  }
  if (nothing) return nothing;
  const replies = readable(attempts).map((attempt) => ({
    ...readReply(attempt),
    written: attempt.text,
  }));
  const chosen =
    replies.find((reply) => reply.protocol) ??
    replies.find((reply) => reply.decision.kind === "speak") ??
    replies.find((reply) => reply.decision.kind === "none" && reply.decision.reason !== "empty");
  const silent = silentReason({ attempts });
  if (!chosen) return { kind: "none", reason: silent ?? "empty" };
  const { decision, protocol, written } = chosen;
  if (decision.kind === "action") return action(decision.action);
  if (decision.kind === "none") {
    onDrop?.(
      whyDropped({
        text: written,
        reason: decision.reason,
        prose: !protocol,
        locale,
        clockTimesFrom,
      }),
    );
    return decision.reason === "not-understood"
      ? decision
      : { kind: "none", reason: silent ?? decision.reason };
  }
  return speakable({
    text: decision.text,
    prose: !protocol,
    maxWords,
    locale,
    clockTimesFrom,
    onDrop,
  });
}

/**
 * The text a `compose` run wrote: the answer tool's, else a strict `SAY` line,
 * else prose that is neither narration nor a report. Empty means the call
 * speaks the flow author's fallback.
 */
export function readComposeAnswer({
  attempts,
  maxWords,
  locale,
  clockTimesFrom,
  onDrop,
}: Speech & { attempts: readonly Attempt[]; onDrop?: OnDrop }): {
  text: string;
  reason?: CallNoAnswerReason;
} {
  const finish = ({ text, prose }: { text: string; prose: boolean }) => {
    const result = isWrittenReport({ text })
      ? ({ kind: "none", reason: "unusable" } as const)
      : speakable({ text, prose, maxWords, locale, clockTimesFrom, onDrop });
    if (isWrittenReport({ text }))
      onDrop?.({ rule: "a written report, not a spoken text", match: text });
    return result.kind === "speak"
      ? { text: result.text }
      : {
          text: "",
          reason: result.kind === "none" ? result.reason : ("unusable" as const),
        };
  };
  let nothing: ReturnType<typeof finish> | undefined;
  for (const attempt of attempts) {
    const parsed = ComposeAnswerSchema.safeParse(attempt.answer);
    if (!parsed.success) continue;
    const result = finish({ text: parsed.data.text ?? "", prose: false });
    if (!isWorthAnother(result.reason)) return result;
    nothing = result;
  }
  if (nothing) return nothing;
  const candidates = readable(attempts).filter(
    (attempt) => attempt.text.trim() !== "",
  );
  for (const attempt of candidates) {
    const { decision, protocol } = readReply(attempt);
    if (protocol && decision.kind === "speak")
      return finish({ text: decision.text, prose: false });
  }
  const silent = silentReason({ attempts });
  const written = candidates.map((attempt) =>
    finish({ text: attempt.text, prose: true }),
  );
  return (
    written.find((result) => result.text !== "") ?? {
      text: "",
      reason: silent ?? written[0]?.reason ?? "empty",
    }
  );
}
