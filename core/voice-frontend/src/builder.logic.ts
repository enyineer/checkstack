import { requiredMessage, type SettingsPageDescriptor } from "@checkstack/common";
import { integrationSettingsPage } from "@checkstack/integration-common";
import {
  autoLayout,
  defaultCallFlowGraph,
  describeSince,
  voiceSettingsPage,
  type FlowGraph,
  type FlowIssue,
  type FlowNodeCatalog,
} from "@checkstack/voice-common";

/** The editor's working copy of a flow. */
export interface FlowDraft {
  name: string;
  graph: FlowGraph;
  isDefault: boolean;
  ownerTeamId: string | null;
}

/** A new flow starts from the default call, laid out so the canvas shows it tidily. */
export function newFlowDraft({
  catalog,
}: {
  catalog: FlowNodeCatalog;
}): FlowDraft {
  return {
    name: "",
    graph: autoLayout({ graph: defaultCallFlowGraph(), catalog }),
    isDefault: false,
    ownerTeamId: null,
  };
}

export function isFlowDraftDirty({
  draft,
  baseline,
}: {
  draft: FlowDraft;
  baseline: FlowDraft;
}): boolean {
  return JSON.stringify(draft) !== JSON.stringify(baseline);
}

export function setLocalizedText({
  text,
  locale,
  value,
}: {
  text: Record<string, string> | undefined;
  locale: string;
  value: string;
}): Record<string, string> {
  return { ...text, [locale]: value };
}

/** Insert `{{name}}` at the selection of a text; returns the new text and caret. */
export function insertVariable({
  text,
  selectionStart,
  selectionEnd,
  variable,
}: {
  text: string;
  selectionStart: number;
  selectionEnd: number;
  variable: string;
}): { text: string; caret: number } {
  const token = `{{${variable}}}`;
  const start = Math.max(0, Math.min(selectionStart, text.length));
  const end = Math.max(start, Math.min(selectionEnd, text.length));
  return {
    text: text.slice(0, start) + token + text.slice(end),
    caret: start + token.length,
  };
}

/** The editor's section a validation issue belongs to (page-level issues belong to the flow). */
export function flowEditorIssues({
  issues,
  name,
}: {
  issues: readonly FlowIssue[];
  name: string;
}): Array<{ section: "basics" | "flow"; anchor: string; message: string }> {
  const out: Array<{
    section: "basics" | "flow";
    anchor: string;
    message: string;
  }> = [];
  if (name.trim() === "") {
    out.push({
      section: "basics",
      anchor: "vc-name",
      message: requiredMessage({ field: "name" }),
    });
  }
  for (const issue of issues) {
    out.push({
      section: "flow",
      anchor: issue.nodeId ? `vc-node-${issue.nodeId}` : "vc-section-flow",
      message: issue.message,
    });
  }
  return out;
}

/** The part of a problem the preview needs (the problems list row, trimmed). */
export interface PreviewProblem {
  id: string;
  title: string;
  summary: string | null;
  severity: "info" | "warning" | "error" | "critical";
  /** A Date, or the ISO string it travels as. */
  openedAt: Date | string;
}

/**
 * The call variables a real call would carry for this problem (the same names
 * `buildCallVariables` produces from a notification), plus its summary. A
 * problem severity `error` is `critical` on a call: that is how an on-call alert reads.
 */
export function variablesFromProblem({
  problem,
  now = new Date(),
}: {
  problem: PreviewProblem;
  now?: Date;
}): Record<string, string> {
  return {
    "problem.title": problem.title,
    "problem.severity":
      problem.severity === "error" ? "critical" : problem.severity,
    ...(problem.summary
      ? { "problem.summary": problem.summary.slice(0, 400) }
      : {}),
    since: describeSince({
      timestamp: new Date(problem.openedAt).toISOString(),
      now,
    }),
  };
}

/** What a flow author should know about spoken answers right now. */
export interface SpeechNotice {
  tone: "warning" | "info";
  title: string;
  text: string;
  /** What to do about it: each step ends with a link to the page it names. */
  steps: ReadonlyArray<{
    text: string;
    page: SettingsPageDescriptor;
    section?: string;
  }>;
}

/**
 * The notices a listen step shows: spoken answers need the speech engine and
 * model; the assistant mode needs an AI connection. Keys always work, which is
 * what the text says to keep the author calm.
 */
export function speechNotices({
  mode,
  speech,
}: {
  mode: "keywords" | "assistant";
  speech:
    | {
        recognition: { available: boolean; reason?: string };
        assistant: { available: boolean };
      }
    | undefined;
}): SpeechNotice[] {
  if (!speech) return [];
  const notices: SpeechNotice[] = [];
  if (!speech.recognition.available) {
    notices.push({
      tone: "warning",
      title: "Spoken answers are not enabled yet",
      text: `${speech.recognition.reason ?? "Speech recognition is not ready."} Until then, callers answer this step with the keys.`,
      steps: [
        { text: "Set it up under", page: voiceSettingsPage, section: "speech" },
      ],
    });
  }
  if (mode === "assistant" && !speech.assistant.available) {
    notices.push({
      tone: "info",
      title: "No AI connection",
      text: "Without one, calls understand only the phrases of the spoken answers.",
      steps: [
        {
          text: "Add an AI connection under",
          page: integrationSettingsPage,
        },
        {
          text: "then choose it under",
          page: voiceSettingsPage,
          section: "assistant",
        },
      ],
    });
  }
  return notices;
}
