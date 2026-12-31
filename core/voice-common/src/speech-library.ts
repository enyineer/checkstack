import { z } from "zod";
import { LanguageTagSchema, SpeechLanguagesSchema } from "./speech-languages";

/**
 * The speech library: every way calls can speak (text to speech) or
 * listen (speech to text), with the facts an administrator needs to choose.
 * Pure data shared by the backend, the frontend and the license test.
 */

export const SPEECH_KINDS = ["tts", "stt", "both"] as const;
export type SpeechKind = (typeof SPEECH_KINDS)[number];

/**
 * How an entry is set up:
 * - `install`: a local engine downloaded into the data volume of every server;
 * - `self-hosted`: a server of your own (OpenAI-compatible audio API);
 * - `cloud`: a vendor API with a key;
 * - `provider-native`: the call provider (Twilio) does the speech itself.
 */
export const SPEECH_SETUP_KINDS = [
  "install",
  "self-hosted",
  "cloud",
  "provider-native",
] as const;
export type SpeechSetupKind = (typeof SPEECH_SETUP_KINDS)[number];

/**
 * A CPU architecture as `process.arch` names it (`x64`, `arm64`, ...). OPEN: a
 * new architecture needs no change here.
 */
export const SpeechArchSchema = z.string().regex(/^[a-z0-9_]{2,16}$/);
export type SpeechArch = z.infer<typeof SpeechArchSchema>;

export const SpeechLicenseSchema = z.object({
  /** SPDX identifier (or an expression such as `LGPL-2.1-or-later`). */
  spdx: z.string().min(1).max(80),
  /** What it covers: the engine, one library, one voice or model file. */
  scope: z.string().min(1).max(120),
  /** Where the license was verified. */
  url: z.string().url().optional(),
});
export type SpeechLicense = z.infer<typeof SpeechLicenseSchema>;

export const SpeechRequirementsSchema = z.object({
  cpuCores: z.number().int().min(0).max(128),
  /** Cores for comfortable speed, when more than the minimum (shown as a hint). */
  recommendedCpuCores: z.number().int().min(0).max(128).optional(),
  ramMb: z.number().int().min(0),
  diskMb: z.number().int().min(0),
  gpu: z.enum(["none", "recommended", "required"]),
  /** Architectures a local engine runs on (empty for a remote service). */
  arches: z.array(SpeechArchSchema),
});
export type SpeechRequirements = z.infer<typeof SpeechRequirementsSchema>;

/**
 * The shape of the saved connection of a remote entry (a server of your own, a
 * vendor API), declared by the entry: the settings form starts from it.
 */
export const SpeechConnectionSchema = z.object({
  /** When set the administrator cannot change the base URL (a vendor API: the key is only ever sent there). */
  fixedBaseUrl: z.string().url().optional(),
  /** Values a new connection starts with, and what a blank saved value falls back to. */
  defaults: z.object({
    baseUrl: z.string().default(""),
    model: z.string().default(""),
    voice: z.string().default(""),
  }),
  /** Placeholders of the settings form (examples, never values that are used). */
  placeholders: z
    .object({
      baseUrl: z.string().optional(),
      model: z.string().optional(),
      voice: z.string().optional(),
      secret: z.string().optional(),
    })
    .default({}),
});
export type SpeechConnectionShape = z.infer<typeof SpeechConnectionSchema>;

export const SpeechLibraryEntryMetaSchema = z.object({
  /** PERSISTED (desired-state rows reference it): never rename. */
  id: z
    .string()
    .max(64)
    // A folder name on disk: no dots but the one behind the plugin id.
    .regex(/^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)?$/),
  name: z.string().min(1).max(80),
  kind: z.enum(SPEECH_KINDS),
  setup: z.enum(SPEECH_SETUP_KINDS),
  /** One or two sentences for a person who does not know the engine: no license names, no API paths. */
  summary: z.string().max(240),
  /** What a caller hears (or how well answers are understood) in two or three words: "Natural voice". Shown first. */
  quality: z.string().min(1).max(40).optional(),
  requirements: SpeechRequirementsSchema,
  /** Typical time to first audio / to a transcript, in words. */
  latency: z.string().max(120),
  /** What the entry speaks, as tags (see `SpeechLanguagesSchema`): the UI names and filters them. */
  languages: SpeechLanguagesSchema,
  cost: z.string().max(160),
  /** Where texts and audio go. */
  privacy: z.string().max(240),
  pros: z.array(z.string().max(120)).max(5),
  cons: z.array(z.string().max(120)).max(5),
  /** The license of the engine AND of every model/voice/library file. */
  licenses: z.array(SpeechLicenseSchema).min(1),
  /** Downloaded only on the administrator's explicit request. */
  installOnRequest: z.boolean(),
  /** Shown (and acknowledged) before a copyleft entry is installed. */
  licenseNotice: z.string().max(600).optional(),
  /**
   * Offered by the "Install a voice" step: among the text to speech entries
   * that have one, the highest rank is the recommended voice.
   */
  recommendedRank: z.number().int().min(0).max(1000).optional(),
  /** Usable only with this phone provider (provider-native speech). */
  onlyWithProvider: z.string().max(64).optional(),
});
export type SpeechLibraryEntryMeta = z.infer<
  typeof SpeechLibraryEntryMetaSchema
>;

// -- speaking speed ------------------------------------------------------------

/** 1 is an engine's normal speed; 0.8 is slower. */
export const SpeechSpeedRangeSchema = z.object({
  min: z.number().positive(),
  max: z.number().positive(),
});
export type SpeechSpeedRange = z.infer<typeof SpeechSpeedRangeSchema>;

/** Why `speed` cannot be used for the engine called `name`, as a sentence; undefined when it can. */
export function speedProblem({
  name,
  range,
  speed,
}: {
  name: string;
  range: SpeechSpeedRange | null | undefined;
  speed: number;
}): string | undefined {
  if (!range) return `The speed of "${name}" cannot be changed.`;
  if (speed >= range.min && speed <= range.max) return undefined;
  return `Choose a speed between ${Math.round(range.min * 100)} % and ${Math.round(range.max * 100)} %.`;
}

// -- licenses -----------------------------------------------------------------

const PERMISSIVE = new Set([
  "MIT",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BSD-4-Clause",
  "Apache-2.0",
  "ISC",
  "CC-BY-4.0",
  "CC-BY-3.0",
  "CC0-1.0",
  "MPL-2.0",
  "Unlicense",
  "Zlib",
  "public-domain",
]);

/** Licenses that are compatible with bundling in an Elastic-2.0 product. */
export function isPermissiveLicense({ spdx }: { spdx: string }): boolean {
  return PERMISSIVE.has(spdx);
}

/** GPL, LGPL, AGPL, SSPL and non-commercial licenses: install-on-request only. */
export function isRestrictiveLicense({ spdx }: { spdx: string }): boolean {
  return !isPermissiveLicense({ spdx });
}

/** True when an entry carries any license that is not permissive. */
export function needsLicenseAcknowledgement({
  licenses,
}: {
  licenses: readonly SpeechLicense[];
}): boolean {
  return licenses.some((license) =>
    isRestrictiveLicense({ spdx: license.spdx }),
  );
}

// -- RPC shapes ---------------------------------------------------------------

export const SPEECH_POD_STATES = [
  "not_installed",
  "installing",
  "ready",
  "failed",
] as const;

export const SpeechLibraryPodSchema = z.object({
  label: z.string(),
  thisServer: z.boolean(),
  state: z.enum(SPEECH_POD_STATES),
  reason: z.string().optional(),
  /** 0..1 while installing. */
  progress: z.number().min(0).max(1).optional(),
  /** Whether this server meets the entry's requirements (cores, architecture). */
  meetsRequirements: z.boolean(),
  requirementIssues: z.array(z.string()),
});
export type SpeechLibraryPod = z.infer<typeof SpeechLibraryPodSchema>;

/**
 * One alternative of an entry that installs exactly ONE of several artifacts
 * (the whisper models): what to show in the picker and which is in use.
 */
export const SpeechLibraryVariantSchema = z.object({
  /** The artifact id that is installed when this variant is chosen. */
  id: z.string().min(1).max(64),
  label: z.string().max(120),
  /** One line on the trade-off (accuracy, speed, size). */
  description: z.string().max(300),
  sizeBytes: z.number().int().min(0),
  /** The variant installed now (the choice every server follows). */
  selected: z.boolean(),
  /** The variant that suits the CPU of the server that answered. */
  recommended: z.boolean(),
  /** What this variant speaks, when it differs from the entry's default. */
  languages: SpeechLanguagesSchema.nullable().default(null),
  /** Names of the other library entries it installs and uses (eSpeak NG). */
  requires: z.array(z.string()).default([]),
  /** A sentence to read before choosing it (a third-party program it uses). */
  notice: z.string().nullable().default(null),
  /** The license notice to acknowledge when it uses an entry with a copyleft license. */
  licenseNotice: z.string().nullable().default(null),
});
export type SpeechLibraryVariant = z.infer<typeof SpeechLibraryVariantSchema>;

/** One part of an entry that is added and removed on its own (a language pack). */
export const SpeechLibraryPackSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().max(160),
  languages: z.array(LanguageTagSchema),
  /** Bytes this pack downloads (the files shared by all packs not included). */
  sizeBytes: z.number().int().min(0),
  /** Chosen to be installed (every server follows it). */
  installed: z.boolean(),
  /** The first choice for a language your call flows use. */
  suggested: z.boolean(),
  /** Per server, only for an installed pack. */
  servers: z
    .array(
      z.object({
        label: z.string(),
        thisServer: z.boolean(),
        state: z.enum(SPEECH_POD_STATES),
        reason: z.string().optional(),
        progress: z.number().min(0).max(1).optional(),
      }),
    )
    .default([]),
});
export type SpeechLibraryPack = z.infer<typeof SpeechLibraryPackSchema>;

/** A voice of a text-to-speech entry: which one speaks is the administrator's choice (no download needed to switch). */
export const SpeechLibraryVoiceSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().max(80),
  description: z.string().max(200),
  /** The language and dialect it speaks (a BCP-47 tag); null when the entry does not say. */
  language: LanguageTagSchema.nullable().default(null),
  /** The voice that speaks now. */
  selected: z.boolean(),
  /** How fast it speaks: 1 is normal, 0.8 slower. */
  speed: z.number().default(1),
});
export type SpeechLibraryVoice = z.infer<typeof SpeechLibraryVoiceSchema>;

/**
 * One pinned file of an entry, as the offline bundle lists it: where it comes
 * from, its checksum and size. An administrator without internet access downloads
 * it elsewhere and uploads it here; `uploaded` is true once the shared storage
 * holds it, so every server installs from there.
 */
export const SpeechLibraryFileSchema = z.object({
  artifactId: z.string().min(1).max(64),
  /** A readable name: the variant label, or the artifact id. */
  label: z.string().max(160),
  platforms: z.array(z.string().max(32)).max(8),
  url: z.string().max(600),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  size: z.number().int().min(1),
  uploaded: z.boolean(),
});
export type SpeechLibraryFile = z.infer<typeof SpeechLibraryFileSchema>;

/**
 * Upload one pinned file: `PUT /api/voice<route>/<entryId>/<sha256>` with the raw
 * bytes as the body (a plain HTTP route, oRPC bodies are JSON).
 */
export const SPEECH_UPLOAD_ROUTE = "/speech-upload";

export const SpeechLibraryEntryStatusSchema = z.object({
  meta: SpeechLibraryEntryMetaSchema,
  installed: z.boolean(),
  /** Remote entries (self-hosted, cloud): the connection is saved. */
  configured: z.boolean(),
  installedAt: z.string().nullable(),
  licenseAcknowledgedAt: z.string().nullable(),
  licenseAcknowledgedBy: z.string().nullable(),
  /** Remote entries: what the connection form offers (null for an installed engine). */
  connection: SpeechConnectionSchema.nullable().default(null),
  /** Remote entries: the saved non-secret settings. */
  settings: z
    .object({
      baseUrl: z.string(),
      model: z.string(),
      voice: z.string(),
      apiKeySecretId: z.string().nullable(),
    })
    .nullable(),
  pods: z.array(SpeechLibraryPodSchema),
  /** Total bytes the artifacts of one install download. */
  downloadBytes: z.number().int(),
  /** Entries that install one of several artifacts: the alternatives (empty otherwise). */
  variants: z.array(SpeechLibraryVariantSchema).default([]),
  /** Entries made of parts that are added one by one: the parts, installed ones first (empty otherwise). */
  packs: z.array(SpeechLibraryPackSchema).default([]),
  /** Text to speech models with several voices: the voices and the selected one (empty otherwise). */
  voices: z.array(SpeechLibraryVoiceSchema).default([]),
  /** The slowest and fastest speed its voices can be set to (null: the speed cannot be changed). */
  speedRange: SpeechSpeedRangeSchema.nullable().default(null),
  /** How fast the voice that speaks now does (1 is normal): also for an entry without voices. */
  speed: z.number().default(1),
  /**
   * Default speeds that depend on the language spoken (`de` -> 0.9), of an
   * engine without listed voices. Empty once a speed is saved.
   */
  speedByLanguage: z.record(z.string(), z.number()).default({}),
  /** The pinned files of the entry, for an upload without internet access (empty for a connection). */
  files: z.array(SpeechLibraryFileSchema).default([]),
  /** The display name of the call provider `meta.onlyWithProvider` names (null when that provider is not installed). */
  onlyWithProviderName: z.string().nullable().default(null),
  /** Why the engine program itself is missing on this server (a build without it), if it is. */
  engineProblem: z.string().max(500).optional(),
});
export type SpeechLibraryEntryStatus = z.infer<
  typeof SpeechLibraryEntryStatusSchema
>;

export const SpeechEnginePreferenceSchema = z.object({
  default: z.string().max(64).nullable(),
  byLocale: z.record(z.string().max(16), z.string().max(64)),
});
export type SpeechEnginePreference = z.infer<
  typeof SpeechEnginePreferenceSchema
>;

export const SpeechLibrarySchema = z.object({
  entries: z.array(SpeechLibraryEntryStatusSchema),
  storage: z.object({
    state: z.enum(["ready", "unconfigured", "unavailable"]),
    message: z.string().optional(),
  }),
  preferences: z.object({
    tts: SpeechEnginePreferenceSchema,
    stt: SpeechEnginePreferenceSchema,
  }),
  /** The entry the "Install a voice" step offers with one click (null: none to offer). */
  recommendedVoiceId: z.string().max(64).nullable().default(null),
  /** The speech recognition entry offered with one click (null: none to offer). */
  recommendedRecognitionId: z.string().max(64).nullable().default(null),
});
export type SpeechLibrary = z.infer<typeof SpeechLibrarySchema>;

export const InstallSpeechEntryInputSchema = z.object({
  entryId: z.string().min(1).max(64),
  /** Required (true) for an entry with a non-permissive license. */
  acknowledgeLicense: z.boolean().optional(),
  /** An entry with alternatives (the whisper models): the variant id to install. Defaults to the recommended one. */
  variantId: z.string().max(64).optional(),
  /**
   * An entry with packs (languages): the packs to add; installed packs stay.
   * Absent: the packs for the languages your call flows use.
   */
  packIds: z
    .array(z.string().min(1).max(64))
    .min(1)
    .max(200)
    .optional()
    .describe(
      "Language packs to add, by the pack ids of the speech library. Installed packs stay. Absent: the packs for the languages the call flows use.",
    ),
});

export const UninstallSpeechEntryInputSchema = z.object({
  entryId: z.string().min(1).max(64),
  /** An entry with packs: remove only these (the last one removes the entry). Absent: everything. */
  packIds: z
    .array(z.string().min(1).max(64))
    .min(1)
    .max(200)
    .optional()
    .describe(
      "Language packs to remove. Absent: the whole engine is uninstalled.",
    ),
});

export const ConfigureSpeechServerInputSchema = z.object({
  entryId: z.string().min(1).max(64),
  /** An omitted field keeps its stored value; the first save needs a base URL. */
  baseUrl: z.string().url().max(300).optional(),
  model: z.string().max(120).optional(),
  voice: z.string().max(120).optional(),
  /** A platform secret id holding the API key (never the key itself); null removes it. */
  apiKeySecretId: z.string().max(120).nullable().optional(),
});

// -- pronunciations -------------------------------------------------------------

export const PRONUNCIATION_KINDS = ["respelling", "ipa"] as const;

/** A word of your own with how it is spoken: a respelling ("koo ber net eez") or IPA. */
export const PronunciationInputSchema = z.object({
  word: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(
      /^[A-Za-z0-9][A-Za-z0-9.']*$/,
      "A single word: letters, digits, . and ' only (a hyphen is spoken as a space)",
    ),
  kind: z.enum(PRONUNCIATION_KINDS),
  value: z.string().trim().min(1).max(120),
});
export type PronunciationInput = z.infer<typeof PronunciationInputSchema>;

export const PronunciationSchema = PronunciationInputSchema.extend({
  id: z.string(),
  createdAt: z.string(),
});
export type Pronunciation = z.infer<typeof PronunciationSchema>;

/**
 * A word an installed voice already knows. It is only shown, so the rules of
 * the form for your own words do not apply: an engine may know several words
 * together ("Home Assistant").
 */
export const BuiltInPronunciationSchema = z.object({
  word: z.string(),
  kind: z.enum(PRONUNCIATION_KINDS),
  value: z.string(),
});
export type BuiltInPronunciation = z.infer<typeof BuiltInPronunciationSchema>;

export const PronunciationListSchema = z.object({
  /** Your own words; they win over the built-in ones. */
  custom: z.array(PronunciationSchema),
  /** The words Checkstack already pronounces (read only). */
  builtIn: z.array(BuiltInPronunciationSchema),
});

export const PreviewSpeechInputSchema = z.object({
  /** The engine to try; the default voice engine when absent. */
  entryId: z.string().min(1).max(64).optional(),
  /** The voice to try; the selected one when absent. */
  voiceId: z.string().min(1).max(64).optional(),
  /** The sentence; a built-in sample when absent. */
  text: z.string().trim().min(1).max(300).optional(),
  /** A speed to try before saving it (1 is normal); the saved one when absent. */
  speed: z.number().positive().optional(),
});

/** How fast a voice speaks, to save. */
export const SetSpeechSpeedInputSchema = z.object({
  entryId: z.string().min(1).max(64),
  /** The voice; the one that speaks now when absent (and for an engine without voices). */
  voiceId: z.string().min(1).max(64).optional(),
  speed: z
    .number()
    .positive()
    .describe(
      "1 is the normal speed, 0.85 speaks slower, 1.15 faster. The entry's speedRange gives the limits.",
    ),
});

export const PreviewSpeechResultSchema = z.object({
  /** A mono 16-bit WAV (8 kHz: what a caller hears), base64. */
  audioBase64: z.string(),
  mimeType: z.literal("audio/wav"),
  durationMs: z.number().int(),
  /** How long the server took to speak it, first audio included. */
  synthMs: z.number().int(),
  engineId: z.string(),
  voiceId: z.string().nullable(),
  text: z.string(),
});
export type PreviewSpeechResult = z.infer<typeof PreviewSpeechResultSchema>;

export const PreviewFillerPhrasesResultSchema = z.object({
  /** The phrases, in the order they are heard. */
  phrases: z.array(z.string()),
  /** A mono 16-bit WAV (8 kHz) of them all with a pause between, base64. */
  audioBase64: z.string(),
  mimeType: z.literal("audio/wav"),
});
export type PreviewFillerPhrasesResult = z.infer<
  typeof PreviewFillerPhrasesResultSchema
>;

/**
 * The library as an assistant reads it: what each entry is, whether it runs and
 * what installing it means. Pinned files, addresses and texts for the page are
 * left out, or the list is cut off after the first entry.
 */
export function projectSpeechLibraryForModel(output: unknown): unknown {
  const parsed = SpeechLibrarySchema.safeParse(output);
  if (!parsed.success) return output;
  const { entries, ...rest } = parsed.data;
  return {
    ...rest,
    entries: entries.map(({ meta, variants, voices, packs, pods, ...entry }) => ({
      id: meta.id,
      name: meta.name,
      kind: meta.kind,
      setup: meta.setup,
      summary: meta.summary,
      languages:
        meta.languages.kind === "tags"
          ? meta.languages.tags.join(", ")
          : packs.length > 0
            ? "see packs"
            : meta.languages,
      ramMb: meta.requirements.ramMb,
      cpuCores: meta.requirements.cpuCores,
      licenses: [...new Set(meta.licenses.map((license) => license.spdx))].join(", "),
      ...(meta.licenseNotice ? { licenseNotice: meta.licenseNotice } : {}),
      installed: entry.installed,
      configured: entry.configured,
      ...(entry.engineProblem ? { engineProblem: entry.engineProblem } : {}),
      ...(entry.speedRange
        ? {
            speedRange: entry.speedRange,
            // Listed voices have their own speed, named with each of them.
            ...(voices.length > 0 ? {} : { speed: entry.speed }),
            ...(Object.keys(entry.speedByLanguage).length > 0
              ? { speedByLanguage: entry.speedByLanguage }
              : {}),
          }
        : {}),
      variants: variants.map((variant) => ({
        id: variant.id,
        label: variant.label,
        ...(variant.selected ? { selected: true } : {}),
        ...(variant.recommended ? { recommended: true } : {}),
        ...(variant.requires.length > 0 ? { alsoInstalls: variant.requires.join(", ") } : {}),
        ...(variant.licenseNotice ? { licenseNotice: variant.licenseNotice } : {}),
      })),
      // One short line per pack: there can be dozens of them.
      ...(packs.length > 0
        ? {
            packs: packs.map(
              (pack) =>
                `${pack.id} (${pack.languages.join(",")})${pack.installed ? " installed" : ""}${pack.suggested ? " suggested" : ""}`,
            ),
          }
        : {}),
      voices: voices.map((voice) => `${voice.id} (${voice.language})${voice.selected ? " selected" : ""}${voice.speed === 1 ? "" : ` speed ${voice.speed}`}`).join(", "),
      servers: pods.map((pod) => ({ label: pod.label, state: pod.state, reason: pod.reason, problems: pod.requirementIssues })),
    })),
  };
}

/**
 * A preview as an assistant reads it: what was said and how long it is. The
 * audio itself is useless to a model and is cut off.
 */
export function projectSpeechPreviewForModel(output: unknown): unknown {
  const parsed = PreviewSpeechResultSchema.safeParse(output);
  if (!parsed.success) return output;
  const { mimeType, durationMs, text } = parsed.data;
  return { format: mimeType, durationMs, text };
}

/** The phrases preview as an assistant reads it: the words, not the audio. */
export function projectFillerPreviewForModel(output: unknown): unknown {
  const parsed = PreviewFillerPhrasesResultSchema.safeParse(output);
  return parsed.success ? { phrases: parsed.data.phrases } : output;
}
