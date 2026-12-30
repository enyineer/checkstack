import { requiredMessage, type SettingsPageDescriptor } from "@checkstack/common";
import { integrationSettingsPage } from "@checkstack/integration-common";
import {
  autoLayout,
  defaultCallFlowGraph,
  describeSince,
  VOICE_NODE_TYPES,
  type FlowLanguage,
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
  /** The language calls of this flow speak and listen in. */
  language: FlowLanguage;
}

/** What a new flow can start from. */
export const FLOW_STARTS = [
  { value: "alert-en", label: "Alert call in English", language: "en" },
  {
    value: "alert-de",
    label: "Alarmanruf (alert call in German)",
    language: "de",
  },
  { value: "blank", label: "Blank flow", language: undefined },
] as const satisfies ReadonlyArray<{
  value: string;
  label: string;
  language: FlowLanguage | undefined;
}>;
export type FlowStart = (typeof FLOW_STARTS)[number]["value"];

/** One step that asks for a key, still without a text, then hang up. */
function blankGraph({ language }: { language: FlowLanguage }): FlowGraph {
  return {
    entryNodeId: "ask",
    nodes: [
      {
        id: "ask",
        type: VOICE_NODE_TYPES.keypress,
        prompt: { [language]: "" },
        keys: ["1"],
        timeoutSeconds: 8,
        maxRetries: 2,
      },
      { id: "hangup", type: VOICE_NODE_TYPES.hangup },
    ],
    edges: ["1", "no-answer", "invalid"].map((port) => ({
      from: { nodeId: "ask", port },
      to: "hangup",
    })),
  };
}

/** A new flow: the alert call in a language, or a blank one, laid out so the canvas shows it tidily. */
export function newFlowDraft({
  catalog,
  start = "alert-en",
  language = "en",
}: {
  catalog: FlowNodeCatalog;
  start?: FlowStart;
  /** The language of a blank flow (an alert call brings its own). */
  language?: FlowLanguage;
}): FlowDraft {
  const spoken =
    FLOW_STARTS.find((candidate) => candidate.value === start)?.language ??
    language;
  return {
    name: "",
    graph: autoLayout({
      graph:
        start === "blank"
          ? blankGraph({ language: spoken })
          : defaultCallFlowGraph({ language: spoken }),
      catalog,
    }),
    isDefault: false,
    ownerTeamId: null,
    language: spoken,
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
      text: `${speech.recognition.reason ?? "Speech recognition is not ready."} Until then, people answer this step with the keys.`,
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

/**
 * The draft in another language. A new flow that is still its untouched start
 * gets that start's texts in the language; texts somebody wrote stay, and the
 * validation says which ones are missing.
 */
export function withLanguage({
  draft,
  language,
  start,
  catalog,
}: {
  draft: FlowDraft;
  language: FlowLanguage;
  /** The start of a NEW flow; undefined when an existing flow is edited. */
  start: FlowStart | undefined;
  catalog: FlowNodeCatalog;
}): { draft: FlowDraft; start: FlowStart | undefined } {
  if (start === undefined || !isUntouchedStart({ draft, start, catalog }))
    return { draft: { ...draft, language }, start };
  const next: FlowStart = start === "blank" ? "blank" : `alert-${language}`;
  const fresh = newFlowDraft({ catalog, start: next, language });
  return {
    draft: { ...draft, language, graph: fresh.graph },
    start: next,
  };
}

/** True while the graph of a new flow is still what its start made. */
export function isUntouchedStart({
  draft,
  start,
  catalog,
}: {
  draft: FlowDraft;
  start: FlowStart;
  catalog: FlowNodeCatalog;
}): boolean {
  const made = newFlowDraft({ catalog, start, language: draft.language });
  return JSON.stringify(made.graph) === JSON.stringify(draft.graph);
}
