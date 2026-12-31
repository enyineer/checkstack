import { FALLBACK_LOCALE } from "./call-flow";

/** The variables a call text may use. Fixed by the platform. */
export const VOICE_TEMPLATE_VARIABLES = [
  {
    name: "system.name",
    label: "system name",
    description: "Name of the affected system",
    example: "Checkout API",
  },
  {
    name: "problem.title",
    label: "problem title",
    description: "What is wrong, in a few words",
    example: "High error rate",
  },
  {
    name: "problem.severity",
    label: "problem severity",
    description: "How bad it is",
    example: "critical",
  },
  {
    name: "since",
    label: "time since the start",
    description: "How long ago the problem started",
    example: "5 minutes ago",
  },
  {
    name: "escalation.level",
    label: "escalation step",
    description: "Which step of the escalation policy makes this call",
    example: "1",
  },
  {
    name: "team.name",
    label: "team name",
    description: "Name of the responsible team",
    example: "Platform",
  },
  {
    name: "instance.name",
    label: "Checkstack name",
    description: "What your Checkstack is called",
    example: "Checkstack",
  },
] as const;

export type VoiceVariableName =
  (typeof VOICE_TEMPLATE_VARIABLES)[number]["name"];

export const VOICE_VARIABLE_NAMES: readonly string[] =
  VOICE_TEMPLATE_VARIABLES.map((variable) => variable.name);

/** Sample values for previews and test calls. */
export const SAMPLE_VARIABLES: Record<string, string> = Object.fromEntries(
  VOICE_TEMPLATE_VARIABLES.map((variable) => [variable.name, variable.example]),
);

const PLACEHOLDER = /\{\{([^{}]*)\}\}/g;

/** Names of every `{{variable}}` a text uses, in order, duplicates kept. */
export function extractVariables({ template }: { template: string }): string[] {
  return [...template.matchAll(PLACEHOLDER)].map((match) =>
    (match[1] ?? "").trim(),
  );
}

/** True when the text opens `{{` without closing it (or the reverse). */
export function hasUnbalancedBraces({
  template,
}: {
  template: string;
}): boolean {
  const stripped = template.replaceAll(PLACEHOLDER, "");
  return stripped.includes("{{") || stripped.includes("}}");
}

/**
 * What a person calls a variable: "problem title", never `problem.title`. A
 * name nobody declared reads as its words, so a mistyped one is still legible.
 */
export function variableLabel({ name }: { name: string }): string {
  return (
    VOICE_TEMPLATE_VARIABLES.find((variable) => variable.name === name)
      ?.label ?? name.replaceAll(/[._-]+/g, " ").trim()
  );
}

/**
 * A call text the way a card, a list or a preview shows it: every variable is
 * its name in brackets ("[problem title] on [system name]"). The braces are
 * the syntax of the text field and appear nowhere else.
 */
export function readableTemplate({ template }: { template: string }): string {
  return template
    .replaceAll(PLACEHOLDER, (_whole, name: string) => {
      const label = variableLabel({ name: name.trim() });
      return label === "" ? "" : `[${label}]`;
    })
    .replaceAll(/\{\{|\}\}/g, "");
}

const MAX_VALUE_LENGTH = 200;

/**
 * A variable value made safe to speak: values come from problem titles and
 * other user-controlled data, so control characters and markup are dropped and
 * the length is bounded.
 */
export function sanitizeSpokenValue({ value }: { value: string }): string {
  const cleaned = value
    // eslint-disable-next-line no-control-regex
    .replaceAll(/[\u0000-\u001F\u007F<>{}]/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();
  return cleaned.length > MAX_VALUE_LENGTH
    ? `${cleaned.slice(0, MAX_VALUE_LENGTH - 3)}...`
    : cleaned;
}

/** Substitute `{{variables}}`; an unknown or missing variable becomes empty. */
export function renderTemplate({
  template,
  variables,
}: {
  template: string;
  variables: Record<string, string>;
}): string {
  return template
    .replaceAll(PLACEHOLDER, (_whole, name: string) =>
      sanitizeSpokenValue({ value: variables[name.trim()] ?? "" }),
    )
    .replaceAll(/\s+/g, " ")
    .trim();
}

/** The text for `locale`, falling back to English, then to any text, then to nothing. */
export function resolveLocalized({
  text,
  locale,
}: {
  text: Record<string, string> | undefined;
  locale: string;
}): string {
  if (!text) return "";
  const exact = text[locale];
  if (exact !== undefined && exact.trim() !== "") return exact;
  const base = text[locale.split("-")[0] ?? locale];
  if (base !== undefined && base.trim() !== "") return base;
  return (
    text[FALLBACK_LOCALE] ??
    Object.values(text).find((value) => value.trim() !== "") ??
    ""
  );
}
