import { FALLBACK_LOCALE, type FlowLanguage } from "./call-flow";

/**
 * The texts and phrases a NEW built-in step starts with, in the other flow
 * languages, keyed by the English default. A new step of a German flow starts
 * with German ones (`localizeNodeConfig`).
 */
const TEXTS: Record<Exclude<FlowLanguage, "en">, Record<string, string>> = {
  de: {
    "Acknowledged. Thank you.": "Bestätigt. Vielen Dank.",
    "Escalating to the next person. Thank you.":
      "Ich leite an die nächste Person weiter. Vielen Dank.",
    "Declined.": "Abgelehnt.",
    "Goodbye.": "Auf Wiederhören.",
  },
};

/** Phrases people say, per language, keyed by the first English default phrase. */
const PHRASES: Record<
  Exclude<FlowLanguage, "en">,
  Record<string, readonly string[]>
> = {
  de: {
    yes: ["ja", "bestätigen", "ich übernehme", "ich kümmere mich darum"],
    no: ["nein", "ablehnen", "weiterleiten"],
  },
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function localize({
  value,
  language,
}: {
  value: unknown;
  language: Exclude<FlowLanguage, "en">;
}): unknown {
  if (Array.isArray(value))
    return value.map((item) => localize({ value: item, language }));
  if (!isRecord(value)) return value;
  const english = value[FALLBACK_LOCALE];
  if (typeof english === "string") {
    const text = TEXTS[language][english];
    // Unknown (or empty) texts stay empty, to be written by the author.
    return { [language]: text ?? "" };
  }
  if (Array.isArray(english)) {
    const first = typeof english[0] === "string" ? english[0] : "";
    return { [language]: [...(PHRASES[language][first] ?? [])] };
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      localize({ value: item, language }),
    ]),
  );
}

/** The configuration of a new step in the flow's language. */
export function localizeNodeConfig({
  config,
  language,
}: {
  config: Record<string, unknown>;
  language: FlowLanguage;
}): Record<string, unknown> {
  if (language === FALLBACK_LOCALE) return config;
  return Object.fromEntries(
    Object.entries(config).map(([key, value]) => [
      key,
      localize({ value, language }),
    ]),
  );
}
