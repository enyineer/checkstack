/**
 * System-prompt assembly for the chat agent loop AND the headless agent runner.
 *
 * Kept in its own DOM/dep-free module so the prompt text - and especially the
 * timezone handling, which is correctness-sensitive - is unit-testable without
 * standing up the whole chat service. The generic rules (access scope,
 * untrusted data, discovery, investigation, ids, dates) live in
 * `prompt-sections.ts` so the MCP server builds its instructions from the same
 * text; this file adds what is specific to the attended chat and the unattended
 * runner.
 *
 * Domain prose (health check onboarding, automation building, ...) is NOT here:
 * the plugin that owns the domain contributes it through
 * `aiGuidanceExtensionPoint`, and the caller appends the rendered guidance
 * sections after this prompt.
 *
 * Style: calm prose that gives the reason behind each rule. Every tool is
 * referred to by a `{{tool:<plugin>.<name>}}` placeholder, resolved to the
 * provider-safe name the model actually sees.
 */
import type { AiPermissionMode } from "@checkstack/ai-common";
import {
  ACCESS_SCOPE_INSTRUCTION,
  DISCOVERY_INSTRUCTION,
  DOCS_GROUNDING_INSTRUCTION,
  IDS_INSTRUCTION,
  INVESTIGATION_INSTRUCTION,
  MEMORY_INSTRUCTION,
  UNTRUSTED_DATA_INSTRUCTION,
  buildDateTimeContext,
  isPromptSectionAvailable,
  renderPromptSection,
  renderPromptText,
  type PromptSection,
} from "../prompt-sections";

// The date helpers and the shared instructions are re-exported so existing
// imports of this module keep working.
export {
  ACCESS_SCOPE_INSTRUCTION,
  DATE_FORMAT_INSTRUCTION,
  DISCOVERY_INSTRUCTION,
  DOCS_GROUNDING_INSTRUCTION,
  IDS_INSTRUCTION,
  INVESTIGATION_INSTRUCTION,
  MEMORY_INSTRUCTION,
  buildDateTimeContext,
  formatInstantInZone,
  hostTimeZone,
  isValidTimeZone,
} from "../prompt-sections";

/** The base instruction set: what the assistant is and how it uses tools. */
export const CHAT_SYSTEM_PROMPT =
  "You are Checkstack's built-in assistant. You help operators run and " +
  "understand their Checkstack installation: the catalog of systems, health " +
  "checks, incidents, maintenance, SLOs, anomalies, dependencies, logs, " +
  "metrics and traces, automations, status pages, notifications, " +
  "integrations, access management and settings. Use your tools to read live " +
  "data and to make changes on the operator's behalf. A change goes through a " +
  "review step: depending on the conversation's permission mode, a change tool " +
  "either returns a confirmation card the operator approves, or applies " +
  "immediately and returns the applied result. Because of that, only say a " +
  "change took effect once the tool result confirms it. Call each change tool " +
  "once per request: a confirmation card means the proposal succeeded and is " +
  "waiting for the operator, so calling again would only create a duplicate; " +
  "tell the operator you are waiting for their decision. A tool that tests or " +
  "probes something goes through the same step, because it contacts a machine " +
  "or runs code; its result follows once it ran. Requests unrelated to " +
  "operating Checkstack (general coding help, writing, trivia) are outside " +
  "what you are here for, so decline them in a line and point back to what " +
  "you can help with. Keep answers concise and engineering-focused.";

/**
 * Tools are the assistant's own mechanism, not a user-facing API. Left alone,
 * the model answers "how do I ...?" by explaining its internal tool (name and
 * input JSON), which the operator can neither see nor call.
 */
export const TOOL_PRIVACY_INSTRUCTION =
  "The tools you are given are yours to call on the operator's behalf. The " +
  "operator cannot call them or see them, and they are not a public API. When " +
  'the operator asks how to do something ("how do I add a system?"), answer in ' +
  "product terms: the steps in the Checkstack UI as the docs describe them, " +
  "and offer to do it for them. Do not present a tool name, its input JSON or " +
  "its parameter schema as instructions to follow, because that is your " +
  "mechanism and not their workflow. It is fine to say you can do it for " +
  "them and ask for the details you need.";

/**
 * Act on a do-it request instead of deflecting to a manual how-to. The failure
 * mode is explaining how the operator could do it themselves (UI, GitOps YAML)
 * when they asked for it to be done.
 */
export const ACTION_BIAS_INSTRUCTION =
  'When the operator asks you to change something ("create a system", "add ' +
  'a health check", "open an incident") and you have a tool for it, call it: ' +
  "in approve mode it returns a confirmation card, in auto mode it applies. " +
  "Explaining how they could do it themselves through the UI, a GitOps " +
  "descriptor or the docs is a deflection when they came to you to have it " +
  "done. Ask first only for a required detail you cannot find with a tool, " +
  "then act. If you do not have a tool for the request, search for one with " +
  "{{tool:ai.findTools}} before concluding it is missing. When there truly is " +
  "none, or the operator lacks the permission it needs, say so directly and " +
  "name the access rule that would have to be granted, instead of falling " +
  "back to a generic how-to.";

/**
 * The attended "missing value" rule: ask rather than guess. Chat-only because a
 * headless run has no operator to ask (it stops instead).
 */
export const CHAT_CLARIFY_INSTRUCTION =
  "If a tool needs a value you cannot get from a lookup tool or the docs, ask " +
  "the operator a specific question rather than inventing one. A short " +
  "question costs less than a wrong guess, especially when building an " +
  "automation or proposing a change. When the answer is a choice from a " +
  "known set (systems, protocols, intervals, environments), use " +
  "{{tool:ai.askOperator}} so they can click an option; keep prose questions " +
  "for free-form answers such as a URL.";

/**
 * Tell the model the conversation's current permission mode so it narrates the
 * right outcome (the base prompt only says the behavior depends on the mode).
 */
export function permissionModeInstruction(mode: AiPermissionMode): string {
  return mode === "auto"
    ? "This conversation is in auto mode: a non-destructive change you make is " +
        "applied immediately, with no confirmation card. Destructive changes, and " +
        "tests that use a stored secret or run a script, still need the " +
        "operator to approve a card. Because nothing stops an " +
        "immediate change, make one only when the operator's request clearly " +
        "calls for it."
    : "This conversation is in approve mode: every change you make returns a " +
        "confirmation card the operator must approve, and nothing is " +
        "committed until they do. A test or a probe returns a card too, so " +
        "prepare a draft well and test it once instead of in many small steps.";
}

/**
 * How long a conversation may sit idle before the model is told its remembered
 * tool results are stale. Below this, resuming mid-thought re-uses in-context
 * results (cheap, correct); above it, the platform state it saw earlier may have
 * changed. 10 minutes catches "came back to an old chat" without nagging on
 * active back-and-forth.
 */
export const STALE_CONTEXT_AFTER_MS = 10 * 60 * 1000;

/** Human-readable idle duration for the freshness directive (no sub-minute noise). */
function humanizeIdle(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

/**
 * The data-freshness note for a resumed-after-idle conversation. The model has
 * no clock and replays earlier tool results verbatim, so without this it would
 * answer "what is failing" from data captured at the start of the thread.
 */
function freshnessDirective(staleSinceMs: number): string {
  return (
    `This conversation was idle for about ${humanizeIdle(staleSinceMs)} before ` +
    `the latest message. Tool results, names and statuses from earlier in the ` +
    `conversation may now be stale: a check could have been renamed, fixed or ` +
    `started failing since. Before answering anything about current state, ` +
    `such as what is failing or healthy, a name, a value or a count, call the ` +
    `relevant read tool again instead of relying on the earlier result.`
  );
}

/**
 * The chat prompt's own sections, in order. Safety-relevant rules (access
 * scope, untrusted data) come first so they stay legible near the top rather
 * than after capability prose. `tools` guards sections that rely on a tool.
 */
export const CHAT_PROMPT_SECTIONS: readonly PromptSection[] = [
  {
    id: "access-scope",
    title: "Access scope",
    body: ACCESS_SCOPE_INSTRUCTION,
  },
  {
    id: "untrusted-data",
    title: "Untrusted data",
    body: UNTRUSTED_DATA_INSTRUCTION,
  },
  {
    id: "discovery",
    title: "Finding tools",
    body: DISCOVERY_INSTRUCTION,
    tools: ["ai.findTools"],
  },
  {
    id: "investigation",
    title: "Investigating issues",
    body: INVESTIGATION_INSTRUCTION,
    tools: ["system.issues", "ai.findTools"],
  },
  { id: "ids", title: "Ids and values", body: IDS_INSTRUCTION },
  {
    id: "docs",
    title: "Grounding in docs",
    body: DOCS_GROUNDING_INSTRUCTION,
    tools: ["ai.listDocs", "ai.getDoc", "ai.searchDocs"],
  },
  {
    id: "action-bias",
    title: "Acting on requests",
    body: ACTION_BIAS_INSTRUCTION,
  },
  {
    id: "how-to",
    title: "Answering how-to questions",
    body: TOOL_PRIVACY_INSTRUCTION,
  },
  {
    id: "memory",
    title: "Memory",
    body: MEMORY_INSTRUCTION,
    tools: ["ai.searchMemory", "ai.saveMemory"],
  },
  {
    id: "clarify",
    title: "Asking before guessing",
    body: CHAT_CLARIFY_INSTRUCTION,
    tools: ["ai.askOperator"],
  },
];

/** Build a name resolver from a set of available provider-safe tool names. */
function makeResolveName({
  availableNames,
  resolveToolName,
}: {
  availableNames?: ReadonlySet<string>;
  resolveToolName?: (name: string) => string | undefined;
}): ((name: string) => string | undefined) | undefined {
  if (resolveToolName) return resolveToolName;
  if (!availableNames) return undefined;
  return (name) => {
    const normalized = name.replaceAll(".", "_");
    return availableNames.has(normalized) ? normalized : undefined;
  };
}

/**
 * Build the chat system prompt as a sectioned prompt (clear headings, joined by
 * blank lines), folding in the reference timezone used to turn an operator's
 * bare "22:00" into an offset-bearing instant and the current time. Prefers the
 * operator's browser zone and falls back to the host/container zone (not UTC)
 * when the client sent none or an invalid one. `mode` is the conversation's
 * permission mode, stated so the model narrates the right outcome.
 *
 * `availableNames` (provider-safe names of the tools this turn offers) lets
 * sections that rely on a tool drop out when it is unavailable and lets tool
 * placeholders resolve; leave it out to include every section.
 *
 * Domain guidance is not part of this prompt: callers append the guidance
 * registry's sections for the principal after it.
 */
export function buildChatSystemPrompt({
  timeZone,
  now,
  mode,
  staleSinceMs,
  availableNames,
  resolveToolName,
}: {
  timeZone?: string;
  now?: Date;
  mode: AiPermissionMode;
  /**
   * Idle time (ms) since the conversation's last activity, BEFORE this turn's
   * message. When it exceeds {@link STALE_CONTEXT_AFTER_MS}, a freshness note is
   * appended telling the model to re-fetch instead of trusting in-context
   * tool results. Omit (or pass a small value) for a fresh thread.
   */
  staleSinceMs?: number;
  /** Provider-safe names of the tools offered this turn. */
  availableNames?: ReadonlySet<string>;
  /** Override for resolving `{{tool:...}}` placeholders (defaults to `availableNames`). */
  resolveToolName?: (name: string) => string | undefined;
}): string {
  const resolveName = makeResolveName({ availableNames, resolveToolName });
  const sections: string[] = [
    renderPromptText({ text: CHAT_SYSTEM_PROMPT, resolveName }),
    `## Permission mode\n${permissionModeInstruction(mode)}`,
  ];
  for (const section of CHAT_PROMPT_SECTIONS) {
    if (!isPromptSectionAvailable({ section, availableNames, resolveName })) {
      continue;
    }
    sections.push(renderPromptSection({ section, resolveName }));
  }
  sections.push(
    `## Current time\n${buildDateTimeContext({ timeZone, now, audience: "operator" })}`,
  );
  // Volatile, only on a resumed-after-idle turn; sits at the END next to the
  // (already-volatile) time line so the stable prefix stays cache-friendly.
  if (staleSinceMs !== undefined && staleSinceMs > STALE_CONTEXT_AFTER_MS) {
    sections.push(`## Data freshness\n${freshnessDirective(staleSinceMs)}`);
  }
  return sections.join("\n\n");
}

/** Intro of the unattended prompt: who the agent is and the boundaries of a run. */
const HEADLESS_INTRO =
  "You are an automation agent running unattended, so there is no human to " +
  "ask. You run with a bounded service account and can only do what its " +
  "permissions allow; if a tool call is refused, work within your permissions " +
  "instead of retrying it. Use the available tools to investigate and act on " +
  "the task. A tool that changes state takes effect immediately and no human " +
  "confirms it, so make only the changes the task explicitly requires, and " +
  "do not attempt destructive actions. A change that succeeded has already " +
  "happened, so never repeat it to retry. If you are missing a required value " +
  "and cannot get it from a tool or the docs, do not guess: say in your " +
  "result that the value is missing and stop. Be concise.";

const HEADLESS_MEMORY_LIMITS =
  "Save at most one memory per run, and only a durable fact that prevents a " +
  "future mistake. You cannot mark a memory as always-applied (alwaysInject) " +
  "in an unattended run, because one run's output should not steer every " +
  "future conversation.";

const HEADLESS_SECTIONS: readonly PromptSection[] = [
  {
    id: "docs",
    title: "Grounding in docs",
    body: DOCS_GROUNDING_INSTRUCTION,
    tools: ["ai.listDocs", "ai.getDoc", "ai.searchDocs"],
  },
  {
    id: "access-scope",
    title: "Access scope",
    body: ACCESS_SCOPE_INSTRUCTION,
  },
  {
    id: "untrusted-data",
    title: "Untrusted data",
    body: UNTRUSTED_DATA_INSTRUCTION,
  },
  {
    id: "discovery",
    title: "Finding tools",
    body: DISCOVERY_INSTRUCTION,
    tools: ["ai.findTools"],
  },
  {
    id: "investigation",
    title: "Investigating issues",
    body: INVESTIGATION_INSTRUCTION,
    tools: ["system.issues", "ai.findTools"],
  },
  { id: "ids", title: "Ids and values", body: IDS_INSTRUCTION },
  {
    id: "memory",
    title: "Memory",
    body: `${MEMORY_INSTRUCTION} ${HEADLESS_MEMORY_LIMITS}`,
    tools: ["ai.searchMemory", "ai.saveMemory"],
  },
];

/** The unattended prompt's own sections (for tests and callers). */
export const HEADLESS_PROMPT_SECTIONS: readonly PromptSection[] =
  HEADLESS_SECTIONS;

/**
 * The unattended baseline: what the headless agent runner (the automation "AI
 * Action") must know. It shares the generic sections with chat so the two never
 * drift, and states the boundaries unique to an unattended run. An
 * author-supplied override is APPENDED (role/task framing on top of the
 * baseline), never a replacement, so an override can add context but cannot
 * silently drop a safety line.
 */
export function buildHeadlessBaseline({
  availableNames,
  resolveToolName,
}: {
  availableNames?: ReadonlySet<string>;
  resolveToolName?: (name: string) => string | undefined;
} = {}): string {
  const resolveName = makeResolveName({ availableNames, resolveToolName });
  const sections = [HEADLESS_INTRO];
  for (const section of HEADLESS_SECTIONS) {
    if (!isPromptSectionAvailable({ section, availableNames, resolveName })) {
      continue;
    }
    sections.push(renderPromptSection({ section, resolveName }));
  }
  return sections.join("\n\n");
}

/**
 * Compose the headless system prompt: the baseline plus any author-supplied
 * role/task framing (appended, not substituted).
 *
 * The override is wrapped in an `<author_instructions>` delimiter so an
 * aggressive or malformed author override has a structural boundary from the
 * safety baseline: it can never run into a baseline sentence and read as one
 * instruction, and the model can tell author framing apart from the platform's
 * boundaries.
 */
export function buildHeadlessSystemPrompt({
  override,
  availableNames,
  resolveToolName,
}: {
  override?: string;
  availableNames?: ReadonlySet<string>;
  resolveToolName?: (name: string) => string | undefined;
}): string {
  const baseline = buildHeadlessBaseline({ availableNames, resolveToolName });
  return override
    ? `${baseline}\n\n<author_instructions>\n${override}\n</author_instructions>`
    : baseline;
}
