import { createExtensionPoint } from "@checkstack/backend-api";
import {
  isMessageRef,
  type ConnectionTestOutcome,
  type Text,
} from "@checkstack/common";
import {
  LanguageTagSchema,
  SpeechLanguagesSchema,
  SpeechConnectionSchema,
  SpeechLibraryEntryMetaSchema,
  pluginMetadata,
} from "@checkstack/voice-common";
import { z } from "zod";

/** A user-visible label: a plain string or a message reference (see `Text` in `@checkstack/common`). */
export const TextSchema = z.custom<Text>(
  (value) => typeof value === "string" || isMessageRef(value),
  "Expected a string or a message reference",
);

/**
 * The platform an artifact is built for: `<os>-<arch>` as Node/Bun name them
 * (`linux-x64`, `linux-arm64`, `darwin-arm64`, `win32-x64`). OPEN: a new
 * platform needs no change here, an entry just lists a source for it. A server
 * installs an entry only when the entry has a source for ITS platform.
 */
export const SpeechPlatformSchema = z
  .string()
  .regex(/^[a-z0-9]+-[a-z0-9_]+$/)
  .max(32);
export type SpeechPlatform = z.infer<typeof SpeechPlatformSchema>;

/** The artifact platform of this process (`process.platform` and `process.arch`). */
export function currentSpeechPlatform({
  platform = process.platform,
  arch = process.arch,
}: { platform?: string; arch?: string } = {}): SpeechPlatform {
  return `${platform}-${arch}`;
}

/**
 * What the file is, which decides how the reconciler unpacks it. OPEN: the
 * kinds the platform unpacks are listed in {@link KNOWN_SPEECH_ARTIFACT_KINDS};
 * a kind it does not know fails that artifact's install with a clear message
 * instead of failing the whole entry's validation, so a plugin written for a
 * newer platform still loads.
 *
 * @public A plugin that ships speech files picks the kind of each file from it.
 */
export const KNOWN_SPEECH_ARTIFACT_KINDS = [
  /** Stored as is (a model file). */
  "file",
  /** An Alpine package: concatenated gzip tar streams; the `.`-prefixed control files are dropped. */
  "apk",
  /** A gzip compressed tar. */
  "tar.gz",
  /** ONE gzip compressed file, unpacked to `fileName` (needs `unpackedBytes`). */
  "gz",
] as const;
export type KnownSpeechArtifactKind =
  (typeof KNOWN_SPEECH_ARTIFACT_KINDS)[number];
export const SpeechArtifactKindSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9.+-]{0,23}$/);
export type SpeechArtifactKind = z.infer<typeof SpeechArtifactKindSchema>;

export const SpeechArtifactSourceSchema = z.object({
  url: z.string().url(),
  /** Lower-case hex SHA-256 of the downloaded file. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  size: z.number().int().positive(),
});
export type SpeechArtifactSource = z.infer<typeof SpeechArtifactSourceSchema>;

export const SpeechArtifactSchema = z.object({
  /** Stable id within the entry; names the folder of the extracted files. */
  id: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,60}$/),
  kind: SpeechArtifactKindSchema,
  /** One source per platform; a platform without one is not supported. */
  sources: z.record(SpeechPlatformSchema, SpeechArtifactSourceSchema),
  /** The license of THIS file (engine, library, voice or model). */
  license: z.object({
    spdx: z.string().min(1),
    url: z.string().url().optional(),
  }),
  /**
   * What the file is, in words, for lists of downloads ("Speech and silence
   * detection"). Only needed where no voice, variant or pack names it.
   */
  label: z.string().min(1).max(120).optional(),
  /** For `file` and `gz`: the name it is stored under. */
  fileName: z.string().max(120).optional(),
  /**
   * For `gz`: the size of the unpacked file. Unpacking stops, and the install
   * fails, when the file grows beyond it.
   */
  unpackedBytes: z.number().int().positive().max(2_000_000_000).optional(),
});
export type SpeechArtifact = z.infer<typeof SpeechArtifactSchema>;

/** How a downloaded engine runs once extracted (paths relative to the entry's folder). */
export const SpeechEngineLayoutSchema = z.object({
  /** The executable, e.g. `usr/bin/flite`. */
  binary: z.string(),
  /** Library directories for `LD_LIBRARY_PATH`. */
  libraryDirs: z.array(z.string()),
  /** Environment variables with a path relative to the entry's folder. */
  envPaths: z.record(z.string(), z.string()).default({}),
});
export type SpeechEngineLayout = z.infer<typeof SpeechEngineLayoutSchema>;

/**
 * An entry that installs exactly ONE of several artifacts (the whisper models:
 * tiny, base or small). The listed artifacts are alternatives; artifacts that
 * are not listed here are always installed.
 */
export const SpeechVariantSchema = z.object({
  /** The `id` of the artifact this variant installs. */
  artifactId: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,60}$/),
  label: TextSchema,
  /** One line on the trade-off, for the picker. */
  description: TextSchema,
  /** CPU cores the variant needs to be usable. The recommended variant is the first one that fits the server. */
  minCpuCores: z.number().int().min(0).max(128).default(0),
  /**
   * More artifacts the variant installs with its own (a variant that is a SET of
   * files, such as the voice files of a language pack). They are alternatives
   * like `artifactId`: installed only with a variant that lists them, so two
   * variants may share an artifact.
   */
  alsoArtifactIds: z
    .array(z.string().regex(/^[a-z0-9][a-z0-9._-]{0,60}$/))
    .max(80)
    .optional(),
  /**
   * Ids of OTHER library entries the variant needs (a language pack's
   * variant needs a speech program). Installing the variant installs them too,
   * and they cannot be uninstalled while the variant is installed. The entry
   * may run their program through `registration.localProgramOf`.
   */
  requiresEntries: z.array(z.string().max(64)).max(4).optional(),
  /** What the variant speaks, when that differs from the entry's `meta.languages`. */
  languages: SpeechLanguagesSchema.optional(),
  /**
   * A sentence to read before choosing it (a license or a third-party program
   * the variant uses). Shown with the variant. When a required entry is not
   * permissively licensed the installer asks for the license acknowledgement.
   */
  notice: TextSchema.optional(),
});
export type SpeechVariant = z.infer<typeof SpeechVariantSchema>;

/**
 * A downloadable part of an entry that an administrator adds and removes on its
 * own (a language pack). Unlike a variant, any number of packs can be installed
 * together, and adding or removing one neither downloads the others again nor
 * interrupts them. Artifacts that no pack lists are shared: they are installed
 * once, with the first pack. Pack files must be of the kind `file` or `gz`.
 */
export const SpeechPackSchema = z.object({
  /** PERSISTED through the artifact ids it installs: never reuse an id for other files. */
  id: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,60}$/),
  /** What an administrator chooses by, e.g. "French and German". */
  label: z.string().min(1).max(160),
  /** What the pack speaks or understands, as BCP-47 tags. */
  languages: z.array(LanguageTagSchema).min(1).max(60),
  artifactIds: z
    .array(z.string().regex(/^[a-z0-9][a-z0-9._-]{0,60}$/))
    .min(1)
    .max(20),
  /**
   * The languages this pack is the first choice for. When several packs have a
   * language, the one that names it here is offered (and used) first.
   */
  preferredFor: z.array(LanguageTagSchema).max(60).default([]),
});
export type SpeechPack = z.infer<typeof SpeechPackSchema>;

/** One voice of a text-to-speech model (the voice files are always installed with it; the administrator picks which one speaks). */
export const SpeechVoiceSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,40}$/),
  label: TextSchema,
  description: TextSchema,
  /** The language and dialect the voice speaks, as a BCP-47 tag (`en-GB`). */
  language: LanguageTagSchema.optional(),
  /**
   * The speed this voice speaks with until an administrator sets one (1 is the
   * engine's normal speed). Only used by an engine with a speed range.
   */
  defaultSpeed: z.number().min(0.25).max(4).optional(),
  /**
   * The artifact that holds the voice. The voice is offered only while that
   * artifact is part of the install: a voice of a variant that is not installed
   * (or of a file an older install never downloaded) is not listed.
   */
  artifactId: z
    .string()
    .regex(/^[a-z0-9][a-z0-9._-]{0,60}$/)
    .optional(),
});
export type SpeechVoice = z.infer<typeof SpeechVoiceSchema>;

export const SpeechLibraryEntrySchema = z
  .object({
    /** What an administrator chooses by. The settings page gets `label` as `name`. */
    meta: SpeechLibraryEntryMetaSchema.omit({ name: true }).extend({
      label: z.string().min(1).max(80),
    }),
    /** Voices of the model; the first is the default. Absent: the engine has one voice. */
    voices: z.array(SpeechVoiceSchema).max(40).optional(),
    /**
     * The speed its engine speaks with until an administrator sets one, for a
     * voice that declares none of its own (and for an engine without listed
     * voices). 1 is the engine's normal speed.
     */
    defaultSpeed: z.number().min(0.25).max(4).optional(),
    /**
     * The same per spoken language (primary subtag, `de`), for an engine
     * without listed voices that speaks some languages faster than others. It
     * wins over `defaultSpeed` for texts in that language.
     */
    defaultSpeedByLanguage: z
      .record(z.string(), z.number().min(0.25).max(4))
      .optional(),
    /** Local engines: what to download (the same set for every pod). */
    artifacts: z.array(SpeechArtifactSchema),
    layout: SpeechEngineLayoutSchema.optional(),
    /** Alternatives among the artifacts, most preferred first. Absent: every artifact is installed. */
    variants: z.array(SpeechVariantSchema).optional(),
    /** Parts that are added and removed one by one (see {@link SpeechPackSchema}). Never together with `variants`. */
    packs: z.array(SpeechPackSchema).max(200).optional(),
    /**
     * Connection entries (`setup` is `self-hosted` or `cloud`): what the settings
     * form offers and starts with. Absent for an installed engine.
     */
    connection: SpeechConnectionSchema.optional(),
  })
  .superRefine((entry, context) => {
    const ids = new Set(entry.artifacts.map((artifact) => artifact.id));
    for (const variant of entry.variants ?? []) {
      for (const id of [
        variant.artifactId,
        ...(variant.alsoArtifactIds ?? []),
      ]) {
        if (!ids.has(id)) {
          context.addIssue({
            code: "custom",
            message: `The variant "${variant.artifactId}" names no file "${id}" of the entry.`,
          });
        }
      }
    }
    if (entry.packs && entry.variants) {
      context.addIssue({
        code: "custom",
        message: "An entry has packs or variants, not both.",
      });
    }
    const packIds = new Set<string>();
    for (const pack of entry.packs ?? []) {
      if (packIds.has(pack.id)) {
        context.addIssue({
          code: "custom",
          message: `Two packs are called "${pack.id}".`,
        });
      }
      packIds.add(pack.id);
      for (const id of pack.artifactIds) {
        const artifact = entry.artifacts.find((item) => item.id === id);
        if (!artifact || !["file", "gz"].includes(artifact.kind)) {
          context.addIssue({
            code: "custom",
            message: `The pack "${pack.id}" names "${id}", which is not a single file of the entry.`,
          });
        }
      }
    }
    for (const artifact of entry.artifacts) {
      if (
        (artifact.kind === "gz" && artifact.unpackedBytes === undefined) ||
        (entry.packs && !["file", "gz"].includes(artifact.kind))
      ) {
        context.addIssue({
          code: "custom",
          message: `The file "${artifact.id}" needs ${artifact.kind === "gz" ? "its unpacked size" : "the kind file or gz (an entry with packs)"}.`,
        });
      }
    }
    for (const voice of entry.voices ?? []) {
      if (voice.artifactId !== undefined && !ids.has(voice.artifactId)) {
        context.addIssue({
          code: "custom",
          message: `The voice "${voice.id}" names no file "${voice.artifactId}" of the entry.`,
        });
      }
    }
  });
export type SpeechLibraryEntry = z.infer<typeof SpeechLibraryEntrySchema>;

/** The resolved saved connection of a remote entry (the API key secret is read for the call). */
export interface SpeechConnection {
  baseUrl: string;
  model: string;
  voice: string;
  /** The resolved secret value; never log it. */
  apiKey: string | undefined;
}

/** How to run the program of an installed engine entry on THIS server. */
export interface SpeechProgram {
  /** Absolute path of the executable (from the entry's `layout.binary`). */
  command: string;
  /** The environment to run it with: its own library directories and data paths, nothing else of the host's. */
  env: Record<string, string>;
}

/** What the platform gives back for a registered entry. */
export interface SpeechLibraryRegistration {
  /**
   * Absolute path of every `file` artifact (by artifact id) of the installed
   * entry on THIS server, or undefined while it is not installed and verified
   * here. An engine plugin loads its model from these paths.
   */
  localFiles(): Promise<Record<string, string> | undefined>;
  /**
   * The program of an installed engine entry (the entry's `layout`) on THIS
   * server, or undefined while it is not installed here. Run it as a
   * subprocess with an argument array (never a shell).
   */
  localProgram(): Promise<SpeechProgram | undefined>;
  /**
   * The program of ANOTHER installed entry, on THIS server: only one of the
   * entries this entry's variants list in `requiresEntries` (anything else is
   * refused). Run it as a subprocess with an argument array, never link it.
   */
  localProgramOf(args: { entryId: string }): Promise<SpeechProgram | undefined>;
  /** Connection entries: the saved connection, or undefined while none is saved. */
  connection(): Promise<SpeechConnection | undefined>;
}

export interface SpeechLibraryRegisterArgs {
  entry: SpeechLibraryEntry;
  /**
   * Why the engine program of this entry is missing on THIS server (a build
   * without it), or undefined when it is there. The settings page shows it
   * next to the install.
   */
  engineProblem?: () => Promise<Text | undefined> | Text | undefined;
  /**
   * Connection entries: check a connection before it is saved (the "Test"
   * button). The platform measures the time and turns a throw into a failed
   * outcome (see `runConnectionTest`).
   */
  testConnection?: (args: {
    connection: SpeechConnection;
  }) => Promise<ConnectionTestOutcome>;
}

export interface SpeechLibraryExtensionPoint {
  /**
   * Add an entry to the library. The platform validates it (license rules
   * included). The engine that speaks or listens for the entry registers
   * through {@link ttsEngineExtensionPoint} (or the speech-to-text point) with
   * `libraryEntryId` set to the entry's id. A duplicate entry id throws, naming
   * both plugins; a plugin's entries leave with the plugin.
   */
  register(args: SpeechLibraryRegisterArgs): SpeechLibraryRegistration;
}

/**
 * Contribute a text-to-speech or speech-to-text engine to the speech library.
 * The platform (voice-backend) DEFINES this contract; each engine SUPPLIES its
 * entry: the metadata an administrator chooses by, the pinned artifacts it
 * downloads (URL, SHA-256, size, license per file) and how it runs. The platform
 * ships NO engine: every engine, the recommended voice included
 * (`meta.recommendedRank`), is a plugin.
 */
export const speechLibraryExtensionPoint =
  createExtensionPoint<SpeechLibraryExtensionPoint>({
    plugin: pluginMetadata,
    id: "speechLibrary",
    contributions: { register: { ids: "legacy", idAt: "entry.meta.id" } },
    description:
      "Contribute a text-to-speech or speech-to-text engine to the speech library.",
    since: "1.0.0",
  });

