import { FALLBACK_LOCALE } from "./call-flow";

/** The variables a call text may use. Fixed by the platform. */
export const VOICE_TEMPLATE_VARIABLES = [
  {
    name: "system.name",
    description: "Name of the affected system",
    example: "Checkout API",
  },
  {
    name: "problem.title",
    description: "Title of the problem",
    example: "High error rate",
  },
  {
    name: "problem.severity",
    description: "Severity of the problem",
    example: "critical",
  },
  {
    name: "since",
    description: "How long ago the problem started",
    example: "5 minutes ago",
  },
  {
    name: "escalation.level",
    description: "Escalation level of this call",
    example: "1",
  },
  {
    name: "team.name",
    description: "Name of the responsible team",
    example: "Platform",
  },
  {
    name: "instance.name",
    description: "Name of this Checkstack instance",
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

/** The text for `locale`, falling back to English, then to nothing. */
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
  return text[FALLBACK_LOCALE] ?? "";
}
