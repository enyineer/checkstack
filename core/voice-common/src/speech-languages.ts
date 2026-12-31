import { z } from "zod";

/**
 * The languages of the speech library, as data a screen can filter and group
 * by: BCP-47 tags (`en-US`), never free text. Names are never stored: the UI
 * derives them from the tag with `Intl.DisplayNames`, in the language of the
 * viewer.
 */

/** A BCP-47 language tag: `en`, `en-US`, `pt-BR`, `zh-Hans`. */
export const LanguageTagSchema = z
  .string()
  .max(35)
  .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, "Expected a BCP-47 language tag");
export type LanguageTag = z.infer<typeof LanguageTagSchema>;

/**
 * What an entry speaks (or understands):
 * - `tags`: exactly these languages and dialects;
 * - `many`: dozens of languages. `count` is the (minimum) number when known,
 *   `tags` the languages worth naming (may be empty: then the entry is offered
 *   under every language filter, as it may speak any of them);
 * - `depends`: it depends on the model or server the administrator runs.
 */
export const SpeechLanguagesSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("tags"),
    tags: z.array(LanguageTagSchema).min(1).max(200),
  }),
  z.object({
    kind: z.literal("many"),
    count: z.number().int().min(2).max(1000).optional(),
    tags: z.array(LanguageTagSchema).max(200).default([]),
  }),
  z.object({ kind: z.literal("depends") }),
]);
export type SpeechLanguages = z.infer<typeof SpeechLanguagesSchema>;

/** The viewer's language, for names (the browser's, else English). */
export function viewerLocale(): string {
  return typeof navigator !== "undefined" && navigator.language
    ? navigator.language
    : "en";
}

/** `en-US` -> `en`. */
export function baseLanguage({ tag }: { tag: string }): string {
  return tag.split("-")[0]!.toLowerCase();
}

function displayNames({
  uiLocale,
  dialect,
}: {
  uiLocale: string;
  dialect: boolean;
}): Intl.DisplayNames | undefined {
  try {
    return new Intl.DisplayNames([uiLocale], {
      type: "language",
      languageDisplay: dialect ? "dialect" : "standard",
    });
  } catch {
    return undefined;
  }
}

/**
 * A readable name of a tag in the viewer's language ("American English",
 * "Deutsch"). A tag the runtime does not know is shown as "Language (xx)" so
 * a raw code never stands alone.
 */
export function languageName({
  tag,
  uiLocale = viewerLocale(),
}: {
  tag: string;
  uiLocale?: string;
}): string {
  let name: string | undefined;
  try {
    name = displayNames({ uiLocale, dialect: true })?.of(tag);
  } catch {
    name = undefined;
  }
  return name && name.toLowerCase() !== tag.toLowerCase()
    ? name
    : `Language (${tag})`;
}

/** The name of the language itself, dialect dropped ("English" for `en-GB`): what the filter offers. */
export function baseLanguageName({
  tag,
  uiLocale = viewerLocale(),
}: {
  tag: string;
  uiLocale?: string;
}): string {
  return languageName({ tag: baseLanguage({ tag }), uiLocale });
}

/** The tags an entry names (empty for `depends` and for a `many` that names none). */
export function languageTagsOf({
  languages,
}: {
  languages: SpeechLanguages;
}): string[] {
  return languages.kind === "depends" ? [] : [...languages.tags];
}

/** One line for a card: "American English, British English", "100+ languages", "Depends on the model you run". */
export function languagesSummary({
  languages,
  uiLocale = viewerLocale(),
}: {
  languages: SpeechLanguages;
  uiLocale?: string;
}): string {
  switch (languages.kind) {
    case "tags": {
      return languages.tags
        .map((tag) => languageName({ tag, uiLocale }))
        .join(", ");
    }
    case "many": {
      return languages.count === undefined
        ? "Many languages"
        : `${languages.count}+ languages`;
    }
    case "depends": {
      return "Depends on the model you run";
    }
  }
}

/**
 * Whether an entry offers a language (a base language such as `en`). An
 * entry that names none (`depends`, or `many` without tags) may speak any, so
 * it is never hidden by a filter.
 */
export function languagesMatch({
  languages,
  language,
}: {
  languages: SpeechLanguages;
  language: string;
}): boolean {
  const tags = languageTagsOf({ languages });
  if (tags.length === 0) return true;
  return tags.some((tag) => baseLanguage({ tag }) === language);
}

/** What a variant of an entry says about itself, for the filter. */
export interface VariantLanguages {
  id: string;
  label: string;
  languages: SpeechLanguages | null;
  selected?: boolean;
}

export interface LanguageOption {
  /** The base language: `en`. */
  value: string;
  name: string;
}

/** The languages present across the library (entries and their voices), sorted by name: the filter's options. */
export function languageOptions({
  sources,
  uiLocale = viewerLocale(),
}: {
  sources: readonly {
    languages: SpeechLanguages;
    voices?: readonly { language?: string | null }[];
    variants?: readonly VariantLanguages[];
  }[];
  uiLocale?: string;
}): LanguageOption[] {
  const bases = new Set<string>();
  for (const source of sources) {
    for (const tag of languageTagsOf({ languages: source.languages }))
      bases.add(baseLanguage({ tag }));
    for (const voice of source.voices ?? [])
      if (voice.language) bases.add(baseLanguage({ tag: voice.language }));
    // A language only a variant that is not installed offers is still worth finding.
    for (const variant of source.variants ?? [])
      if (variant.languages)
        for (const tag of languageTagsOf({ languages: variant.languages }))
          bases.add(baseLanguage({ tag }));
  }
  return [...bases]
    .map((value) => ({
      value,
      name: languageName({ tag: value, uiLocale }),
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name, uiLocale));
}

/**
 * The variant (not in use) that offers a language the entry does not offer
 * now, so a card can say "Spanish with the Multilingual variant". Undefined
 * when the entry offers the language already, or no variant does.
 */
export function variantOffering<
  T extends {
    meta: { languages: SpeechLanguages };
    voices: readonly { language?: string | null }[];
    variants?: readonly VariantLanguages[];
  },
>({
  entry,
  language,
}: {
  entry: T;
  language: string | undefined;
}): VariantLanguages | undefined {
  if (!language || offersNow({ entry, language })) return undefined;
  return (entry.variants ?? []).find(
    (variant) =>
      !variant.selected &&
      variant.languages !== null &&
      languageTagsOf({ languages: variant.languages }).some(
        (tag) => baseLanguage({ tag }) === language,
      ),
  );
}

function offersNow({
  entry,
  language,
}: {
  entry: {
    meta: { languages: SpeechLanguages };
    voices: readonly { language?: string | null }[];
  };
  language: string;
}): boolean {
  return (
    languagesMatch({ languages: entry.meta.languages, language }) ||
    entry.voices.some(
      (voice) =>
        voice.language && baseLanguage({ tag: voice.language }) === language,
    )
  );
}

/**
 * Entries that offer the language ("" or undefined: every entry): by what they
 * name or by the language of a voice, now or with another variant.
 */
export function filterEntriesByLanguage<
  T extends {
    meta: { languages: SpeechLanguages };
    voices: readonly { language?: string | null }[];
    variants?: readonly VariantLanguages[];
  },
>({
  entries,
  language,
}: {
  entries: readonly T[];
  language: string | undefined;
}): T[] {
  if (!language) return [...entries];
  return entries.filter(
    (entry) =>
      offersNow({ entry, language }) ||
      variantOffering({ entry, language }) !== undefined,
  );
}

/** Voices of a language; a voice without one is kept, and so is the one in use. */
export function filterVoicesByLanguage<
  V extends { language?: string | null; selected?: boolean },
>({
  voices,
  language,
}: {
  voices: readonly V[];
  language: string | undefined;
}): V[] {
  if (!language) return [...voices];
  return voices.filter(
    (voice) =>
      voice.selected === true ||
      !voice.language ||
      baseLanguage({ tag: voice.language }) === language,
  );
}

export interface VoiceGroup<V> {
  /** The tag the group shares, or null for voices without one. */
  language: string | null;
  name: string;
  voices: V[];
}

/**
 * Voices grouped by their language tag in first-seen order (a model that
 * speaks one language yields one group: the picker then shows no headings).
 */
export function groupVoicesByLanguage<V extends { language?: string | null }>({
  voices,
  uiLocale = viewerLocale(),
}: {
  voices: readonly V[];
  uiLocale?: string;
}): VoiceGroup<V>[] {
  const groups = new Map<string | null, VoiceGroup<V>>();
  for (const voice of voices) {
    const key = voice.language ?? null;
    let group = groups.get(key);
    if (!group) {
      group = {
        language: key,
        name:
          key === null ? "Other voices" : languageName({ tag: key, uiLocale }),
        voices: [],
      };
      groups.set(key, group);
    }
    group.voices.push(voice);
  }
  return [...groups.values()];
}
