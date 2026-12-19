import { createExtensionPoint } from "@checkstack/backend-api";
import {
  isMessageRef,
  type ConnectionTestOutcome,
  type Text,
} from "@checkstack/common";
import {
  SpeechConnectionSchema,
  SpeechLibraryEntryMetaSchema,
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
 */
export const KNOWN_SPEECH_ARTIFACT_KINDS = [
  /** Stored as is (a model file). */
  "file",
  /** An Alpine package: concatenated gzip tar streams; the `.`-prefixed control files are dropped. */
  "apk",
  /** A gzip compressed tar. */
  "tar.gz",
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
  /** For `file`: the name it is stored under. */
  fileName: z.string().max(120).optional(),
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
});
export type SpeechVariant = z.infer<typeof SpeechVariantSchema>;

/** One voice of a text-to-speech model (the voice files are always installed with it; the administrator picks which one speaks). */
export const SpeechVoiceSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,40}$/),
  label: TextSchema,
  description: TextSchema,
});
export type SpeechVoice = z.infer<typeof SpeechVoiceSchema>;

export const SpeechLibraryEntrySchema = z
  .object({
    meta: SpeechLibraryEntryMetaSchema,
    /** Voices of the model; the first is the default. Absent: the engine has one voice. */
    voices: z.array(SpeechVoiceSchema).max(40).optional(),
    /** Local engines: what to download (the same set for every pod). */
    artifacts: z.array(SpeechArtifactSchema),
    layout: SpeechEngineLayoutSchema.optional(),
    /** Alternatives among the artifacts, most preferred first. Absent: every artifact is installed. */
    variants: z.array(SpeechVariantSchema).optional(),
    /**
     * Connection entries (`setup` is `self-hosted` or `cloud`): what the settings
     * form offers and starts with. Absent for an installed engine.
     */
    connection: SpeechConnectionSchema.optional(),
  })
  .superRefine((entry, context) => {
    const ids = new Set(entry.artifacts.map((artifact) => artifact.id));
    for (const variant of entry.variants ?? []) {
      if (!ids.has(variant.artifactId)) {
        context.addIssue({
          code: "custom",
          message: `The variant "${variant.artifactId}" names no artifact of the entry.`,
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
    id: "voice.speechLibrary",
    description: "Contribute a text-to-speech or speech-to-text engine to the speech library.",
    since: "1.0.0",
  });

export {
  SpeechConnectionSchema,
  type SpeechConnectionShape,
  type SpeechLibraryEntryMeta,
} from "@checkstack/voice-common";
