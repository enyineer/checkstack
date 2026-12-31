import { generateText, type LanguageModel, type LanguageModelUsage } from "ai";

/**
 * Render + summarize the OLDEST turns of a conversation into a running prose
 * summary (context compaction). `batchRowsForSummary` and `foldRowsIntoSummary`
 * decide what is read and what counts as covered; `summarizeTurns` is the
 * impure model call. Split so the former are tested without a model.
 */

/** Minimal message-row shape the renderer reads (a subset of `AiMessageRow`). */
export interface SummaryInputRow {
  role: string;
  content: Record<string, unknown>;
  toolCalls?: Array<Record<string, unknown>> | null;
  modelMessages?: Array<Record<string, unknown>> | null;
}

/** Cap on the transcript fed to one summarizer call, so the summary call
 *  itself can never overflow the window when a huge batch is being compacted. */
export const MAX_SUMMARY_INPUT_CHARS = 24_000;

/** Bound of the summary the model writes. */
const MAX_SUMMARY_OUTPUT_TOKENS = 1200;

/** One row as a `ROLE: text` line, or undefined for a row with nothing to say. */
function renderRow(row: SummaryInputRow): string | undefined {
  const text =
    typeof row.content?.text === "string" ? row.content.text.trim() : "";
  const usedTools =
    (row.toolCalls?.length ?? 0) > 0 || (row.modelMessages?.length ?? 0) > 0;
  if (!text && !usedTools) return undefined;
  const toolNote = usedTools ? " [used tools]" : "";
  return `${row.role.toUpperCase()}: ${text}${toolNote}`.trim();
}

/** A run of rows that fits one summarizer call. */
export interface SummaryBatch {
  transcript: string;
  /** How many of the rows, from the first, this and all earlier batches cover. */
  through: number;
}

/**
 * Render rows (oldest-first) into transcripts of at most `maxChars` each, cut
 * only between rows, so every row is read by the summarizer. The verbose tool
 * payloads are intentionally dropped (they are the bulk being compacted away);
 * a turn that used tools is flagged `[used tools]`. Only a single row longer
 * than the cap is cut.
 */
export function batchRowsForSummary({
  rows,
  maxChars = MAX_SUMMARY_INPUT_CHARS,
}: {
  rows: SummaryInputRow[];
  maxChars?: number;
}): SummaryBatch[] {
  const batches: SummaryBatch[] = [];
  let lines: string[] = [];
  let length = 0;
  for (const [index, row] of rows.entries()) {
    let line = renderRow(row);
    if (line !== undefined && line.length > maxChars) {
      line = `${line.slice(0, maxChars)}\n...[rest of this message truncated]`;
    }
    if (line !== undefined && lines.length > 0 && length + line.length + 1 > maxChars) {
      batches.push({ transcript: lines.join("\n"), through: index });
      lines = [];
      length = 0;
    }
    if (line !== undefined) {
      lines.push(line);
      length += line.length + 1;
    }
  }
  if (rows.length > 0) {
    batches.push({ transcript: lines.join("\n"), through: rows.length });
  }
  return batches;
}

/**
 * Fold the oldest rows of a conversation into its running summary, batch by
 * batch. `persist` is told the last row a summary covers, and only after a
 * summary was really written: a failed or empty one leaves those rows (and
 * everything behind them) in the history.
 */
export async function foldRowsIntoSummary({
  rows,
  priorSummary,
  summarize,
  persist,
  maxChars,
}: {
  rows: Array<SummaryInputRow & { id: string }>;
  priorSummary: string;
  /** The merged summary, or undefined when the model wrote no usable one. */
  summarize: (args: {
    priorSummary: string;
    transcript: string;
  }) => Promise<string | undefined>;
  persist: (args: { summary: string; throughMessageId: string }) => Promise<unknown>;
  maxChars?: number;
}): Promise<{ summary: string; covered: number }> {
  let summary = priorSummary;
  let covered = 0;
  for (const batch of batchRowsForSummary({ rows, maxChars })) {
    if (batch.transcript === "") continue;
    try {
      const next = await summarize({
        priorSummary: summary,
        transcript: batch.transcript,
      });
      const last = rows[batch.through - 1];
      if (!next || !last) break;
      await persist({ summary: next, throughMessageId: last.id });
      summary = next;
      covered = batch.through;
    } catch {
      // FAIL-OPEN: what is not covered stays in the history.
      break;
    }
  }
  return { summary, covered };
}

const SUMMARY_SYSTEM_PROMPT =
  "You compress a chat transcript into a concise running summary for an " +
  "operations assistant. Preserve concrete facts, decisions, entity names and " +
  "ids, numbers/metrics, and any unresolved questions or pending actions. " +
  "Merge the prior summary (if any) with the new excerpt into ONE coherent " +
  "summary. Be terse, factual, and omit pleasantries. Output only the summary.";

/**
 * Fold `transcript` (and any `priorSummary`) into a single updated summary via
 * the same connection's model. Bounded output. Returns the new summary plus the
 * call's token usage so the caller can record it against the spend ledger.
 */
export async function summarizeTurns({
  model,
  priorSummary,
  transcript,
}: {
  model: LanguageModel;
  priorSummary: string;
  transcript: string;
}): Promise<{ summary: string | undefined; usage: LanguageModelUsage }> {
  const prompt = `${
    priorSummary ? `Prior summary:\n${priorSummary}\n\n` : ""
  }New transcript excerpt to fold in:\n${transcript}`;
  const { text, usage, finishReason } = await generateText({
    model,
    system: SUMMARY_SYSTEM_PROMPT,
    prompt,
    maxOutputTokens: MAX_SUMMARY_OUTPUT_TOKENS,
  });
  // A summary cut off by the output limit has lost its end: not usable.
  const summary = finishReason === "length" ? "" : text.trim();
  return { summary: summary || undefined, usage };
}
