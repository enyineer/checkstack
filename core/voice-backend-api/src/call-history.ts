import type {
  CallCommand,
  CallHistoryEntry,
  InterpreterEvent,
} from "@checkstack/voice-common";

/** Entries kept on a call. The opening is kept, then the newest ones. */
export const MAX_HISTORY_ENTRIES = 30;
const OPENING_ENTRIES = 4;
/** Longest spoken text kept, and longest transcript (as much as the timeline keeps). */
export const MAX_HISTORY_TEXT_CHARS = 500;
export const MAX_HISTORY_CALLER_CHARS = 120;

function add({
  history,
  entry,
}: {
  history: CallHistoryEntry[];
  entry: CallHistoryEntry;
}): CallHistoryEntry[] {
  const last = history.at(-1);
  if (entry.text.trim() === "") return history;
  if (last?.speaker === entry.speaker && last.text === entry.text)
    return history;
  const next = [...history, entry];
  if (next.length <= MAX_HISTORY_ENTRIES) return next;
  return [
    ...next.slice(0, OPENING_ENTRIES),
    ...next.slice(next.length - (MAX_HISTORY_ENTRIES - OPENING_ENTRIES)),
  ];
}

/**
 * What the call said, cut to what the caller heard of it: the interrupted
 * sentence keeps its heard part, what was to follow it was never said.
 */
function cutShort({
  history,
  said,
  heard,
}: {
  history: CallHistoryEntry[];
  said: string;
  heard: string;
}): CallHistoryEntry[] {
  const at = history.findLastIndex(
    (entry) =>
      entry.speaker !== "caller" &&
      entry.text === said.slice(0, MAX_HISTORY_TEXT_CHARS),
  );
  const entry = history[at];
  if (!entry) return history;
  const kept = heard.slice(0, MAX_HISTORY_TEXT_CHARS);
  return [
    ...history.slice(0, at),
    ...(kept.trim() === ""
      ? []
      : [{ speaker: entry.speaker, text: kept, interrupted: true }]),
  ];
}

/**
 * The history after one turn of the interpreter: what the caller said, then
 * what the call says in reply. Pure, so a provider's in-process run and the
 * platform's replay of its events keep the same history.
 */
export function historyAfter({
  history,
  event,
  commands,
}: {
  history: CallHistoryEntry[];
  event: InterpreterEvent;
  commands: readonly CallCommand[];
}): CallHistoryEntry[] {
  let next = history;
  if (event.type === "speech") {
    if (event.cutOff) next = cutShort({ history: next, ...event.cutOff });
    next = add({
      history: next,
      entry: {
        speaker: "caller",
        text: event.text.slice(0, MAX_HISTORY_CALLER_CHARS),
      },
    });
  }
  const answer =
    event.type === "speech" && event.reply?.kind === "speak"
      ? event.reply.text
      : undefined;
  for (const command of commands) {
    const spoken =
      command.type === "say"
        ? command.text
        : command.type === "gather" || command.type === "listen"
          ? command.prompt
          : undefined;
    if (spoken === undefined) continue;
    next = add({
      history: next,
      entry: {
        speaker: spoken === answer ? "assistant" : "call",
        text: spoken.slice(0, MAX_HISTORY_TEXT_CHARS),
      },
    });
  }
  return next;
}
