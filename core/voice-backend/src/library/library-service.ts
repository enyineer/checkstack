import { hostname } from "node:os";
import { ORPCError } from "@orpc/server";
import { type ConfigService } from "@checkstack/backend-api";
import {
  extractErrorMessage,
  resolveText,
  runConnectionTest,
  type ConnectionTestResult,
  configString,
  secret,
  SECRET_CLEAR_SENTINEL,
  Versioned,
  unknownName,
} from "@checkstack/common";
import type { AuthorizeSettings } from "@checkstack/secrets-backend-api";
import { secretNameSchema } from "@checkstack/secrets-common";
import {
  StorageError,
  StorageIntegrityError,
} from "@checkstack/storage-backend-api";
import {
  type SpeechConnection,
  type SpeechLibraryEntry,
  type SpeechLibraryRegisterArgs,
  type SpeechPack,
  type SpeechPlatform,
  type SpeechProgram,
  type SpeechVariant,
} from "@checkstack/voice-backend-api";
import {
  needsLicenseAcknowledgement,
  SpeechEnginePreferenceSchema,
  speedProblem,
  type SpeechArch,
  type SpeechEnginePreference,
  type SpeechLibrary,
  type SpeechLibraryEntryMeta,
  type SpeechLibraryEntryStatus,
  type SpeechLibraryFile,
  type SpeechLibraryPack,
  type SpeechLibraryPod,
  type SpeechLibraryVariant,
  type SpeechLibraryVoice,
} from "@checkstack/voice-common";
import { z } from "zod";
import type { SpeechInstallPins, SpeechRemoteSettings } from "../schema";
import { programOf } from "./program";
import {
  entryDirOf,
  installedFilesOf,
  isInstalledLocally,
  packGroupsOf,
  reconcileSpeechEngines,
  type DesiredEntry,
  type PodEntryState,
  type ReconcilerDeps,
} from "./reconciler";
import path from "node:path";
import type { InstallRow, LibraryStore, PodRow } from "./store";

/** The sentinel entry id a pod's liveness heartbeat is stored under. */
export const POD_HEARTBEAT_ENTRY = "__pod__";
export const HEARTBEAT_MS = 30_000;
/** A failed install is retried this often (and an interrupted wait resumes). */
export const RETRY_MS = 60_000;

const PreferencesSchema = z.object({
  tts: SpeechEnginePreferenceSchema,
  stt: SpeechEnginePreferenceSchema,
  /** The voice of each text to speech entry, by entry id (absent: the entry's first voice). */
  voices: z.record(z.string().max(64), z.string().max(64)).default({}),
  /** How fast each voice speaks, by entry id and voice id (absent: the voice's own default). */
  speeds: z
    .record(z.string().max(64), z.record(z.string().max(64), z.number()))
    .default({}),
});
export const preferencesConfig = new Versioned({
  version: 1,
  schema: PreferencesSchema,
});
const PREFERENCES_ID = "speech-library.preferences";
const EMPTY_PREFERENCES: z.infer<typeof PreferencesSchema> = {
  tts: { default: null, byLocale: {} },
  stt: { default: null, byLocale: {} },
  voices: {},
  speeds: {},
};
/** The key the speed of an entry without voices is stored under (no voice id starts with `_`). */
const SPEED_WITHOUT_VOICE = "_engine";

/**
 * The saved speed, else the recommended one of the voice, else the entry's for
 * the language of the text, else the entry's (undefined: the engine's normal
 * speed).
 */
export function speedSettingOf({
  entry,
  speeds,
  voiceId,
  locale,
}: {
  entry: SpeechLibraryEntry;
  speeds: Record<string, number> | undefined;
  voiceId: string | undefined;
  /** Of the text being spoken (`de-DE`), when known. */
  locale?: string;
}): number | undefined {
  const language = locale?.split("-")[0]?.toLowerCase();
  return (
    speeds?.[voiceId ?? SPEED_WITHOUT_VOICE] ??
    entry.voices?.find((voice) => voice.id === voiceId)?.defaultSpeed ??
    (language === undefined
      ? undefined
      : entry.defaultSpeedByLanguage?.[language]) ??
    entry.defaultSpeed
  );
}

/** Why a pod cannot run an entry (empty when it can). Pure. */
export function requirementIssues({
  meta,
  cpuCores,
  arch,
}: {
  meta: Pick<SpeechLibraryEntryMeta, "requirements">;
  cpuCores: number;
  arch: string;
}): string[] {
  const issues: string[] = [];
  const { requirements } = meta;
  if (
    requirements.arches.length > 0 &&
    !requirements.arches.includes(arch as SpeechArch)
  ) {
    issues.push(
      `Runs on ${requirements.arches.join(" and ")}, this server is ${arch || "unknown"}.`,
    );
  }
  if (requirements.cpuCores > 0 && cpuCores < requirements.cpuCores) {
    issues.push(
      `Needs ${requirements.cpuCores} CPU cores, this server has ${cpuCores}.`,
    );
  }
  return issues;
}

/** The artifact ids a variant installs: its own and the ones it lists with it. */
function variantSetOf({ variant }: { variant: SpeechVariant }): string[] {
  return [variant.artifactId, ...(variant.alsoArtifactIds ?? [])];
}

/**
 * The artifacts an install of `entry` holds. An entry with variants installs
 * exactly one of them (`variantId`) with the artifacts it lists beside it;
 * every artifact that no variant mentions is always installed.
 */
export function pinsOf({
  entry,
  variantId,
  packIds = [],
}: {
  entry: SpeechLibraryEntry;
  variantId?: string;
  /** An entry with packs: the packs to hold (its shared files come with them). */
  packIds?: readonly string[];
}): SpeechInstallPins {
  const variants = entry.variants ?? [];
  const packs = entry.packs ?? [];
  const alternatives = new Set([
    ...variants.flatMap((variant) => variantSetOf({ variant })),
    ...packs.flatMap((pack) => pack.artifactIds),
  ]);
  const chosen = new Set([
    ...variants
      .filter((variant) => variant.artifactId === variantId)
      .flatMap((variant) => variantSetOf({ variant })),
    ...packs
      .filter((pack) => packIds.includes(pack.id))
      .flatMap((pack) => pack.artifactIds),
  ]);
  return {
    artifacts: entry.artifacts
      .filter(
        (artifact) => !alternatives.has(artifact.id) || chosen.has(artifact.id),
      )
      .map((artifact) => ({
        id: artifact.id,
        kind: artifact.kind,
        fileName: artifact.fileName,
        ...(artifact.unpackedBytes === undefined
          ? {}
          : { unpackedBytes: artifact.unpackedBytes }),
        sources:
          artifact.sources as SpeechInstallPins["artifacts"][number]["sources"],
      })),
  };
}

/**
 * The variant an install holds: the one whose own artifact is pinned, else the
 * one a new install would pick on a server with `cpuCount` cores.
 */
export function currentVariantOf({
  entry,
  pins,
  cpuCount,
}: {
  entry: SpeechLibraryEntry;
  pins: SpeechInstallPins | undefined;
  cpuCount: number;
}): SpeechVariant | undefined {
  const variants = entry.variants ?? [];
  const pinned = new Set(
    (pins?.artifacts ?? []).map((artifact) => artifact.id),
  );
  // The variant whose whole set is installed (the largest when sets overlap), else the one whose own
  // artifact is (an install made before the variant gained more files).
  const complete = variants
    .filter((variant) =>
      variantSetOf({ variant }).every((id) => pinned.has(id)),
    )
    .toSorted(
      (a, b) =>
        variantSetOf({ variant: b }).length -
        variantSetOf({ variant: a }).length,
    );
  return (
    complete[0] ??
    variants.find((variant) => pinned.has(variant.artifactId)) ??
    recommendedVariantOf({ variants, cpuCount })
  );
}

/** The variant that suits a server with `cpuCount` cores: the first (most preferred) that fits, else the last. */
export function recommendedVariantOf({
  variants,
  cpuCount,
}: {
  variants: readonly SpeechVariant[];
  cpuCount: number;
}): SpeechVariant | undefined {
  return (
    variants.find((variant) => cpuCount >= variant.minCpuCores) ??
    variants.at(-1)
  );
}

/** The ids of the packs an install holds. */
export function installedPackIdsOf({
  entry,
  pins,
}: {
  entry: SpeechLibraryEntry;
  pins: SpeechInstallPins | undefined;
}): string[] {
  if (!pins) return [];
  return (
    packGroupsOf({ packs: entry.packs, pins })?.map((pack) => pack.id) ?? []
  );
}

const baseOf = (tag: string) => tag.split(/[-_]/)[0]!.toLowerCase();

/** The pack offered first for a language: the one that prefers it, else the first that has it. */
export function packForLanguage({
  packs,
  language,
}: {
  packs: readonly SpeechPack[];
  language: string;
}): SpeechPack | undefined {
  const base = baseOf(language);
  return (
    packs.find((pack) =>
      pack.preferredFor.some((tag) => baseOf(tag) === base),
    ) ??
    packs.find((pack) => pack.languages.some((tag) => baseOf(tag) === base))
  );
}

/** The packs for a set of languages (those of the call flows); English when there is none. */
export function suggestedPackIds({
  packs,
  languages,
}: {
  packs: readonly SpeechPack[];
  languages: readonly string[];
}): string[] {
  const wanted = languages.length > 0 ? languages : ["en"];
  return [
    ...new Set(
      wanted
        .map((language) => packForLanguage({ packs, language })?.id)
        .filter((id): id is string => id !== undefined),
    ),
  ];
}

/** The speech recognition entry offered with one click: the highest `recommendedRank` among those that only listen. */
export function recommendedRecognitionOf({
  entries,
}: {
  entries: readonly SpeechLibraryEntry[];
}): string | null {
  const ranked = entries
    .filter(
      (entry) =>
        entry.meta.kind === "stt" &&
        entry.meta.setup === "install" &&
        entry.meta.recommendedRank !== undefined,
    )
    .toSorted((a, b) => b.meta.recommendedRank! - a.meta.recommendedRank!);
  return ranked[0]?.meta.id ?? null;
}

/** The text to speech entry the "Install a voice" step offers: the highest `recommendedRank` of the entries' own metadata. */
export function recommendedVoiceOf({
  entries,
}: {
  entries: readonly SpeechLibraryEntry[];
}): string | null {
  const ranked = entries
    .filter(
      (entry) =>
        entry.meta.kind !== "stt" &&
        entry.meta.setup === "install" &&
        entry.meta.recommendedRank !== undefined,
    )
    .toSorted((a, b) => b.meta.recommendedRank! - a.meta.recommendedRank!);
  return ranked[0]?.meta.id ?? null;
}

/** The voices of an entry, with the chosen one (else the first) marked. */
export function voicesOf({
  entry,
  chosen,
  pinned,
  speeds,
}: {
  entry: SpeechLibraryEntry;
  chosen: string | undefined;
  /** The saved speeds of this entry, by voice id. */
  speeds?: Record<string, number>;
  /** The artifact ids the install holds (or would hold): a voice whose file is not among them is not offered. */
  pinned: ReadonlySet<string>;
}): SpeechLibraryVoice[] {
  const voices = (entry.voices ?? []).filter(
    (voice) => voice.artifactId === undefined || pinned.has(voice.artifactId),
  );
  const selected = voices.some((voice) => voice.id === chosen)
    ? chosen
    : voices[0]?.id;
  return voices.map((voice) => ({
    id: voice.id,
    label: resolveText(voice.label),
    description: resolveText(voice.description),
    language: voice.language ?? null,
    selected: voice.id === selected,
    speed: speedSettingOf({ entry, speeds, voiceId: voice.id }) ?? 1,
  }));
}

function settingsOf({ row }: { row: InstallRow | undefined }) {
  return row?.settings
    ? {
        baseUrl: row.settings.baseUrl,
        model: row.settings.model,
        voice: row.settings.voice,
        apiKeySecretId: row.settings.apiKeySecretName,
      }
    : null;
}

export interface StoragePort {
  state(): Promise<{
    state: "ready" | "unconfigured" | "unavailable";
    message?: string;
  }>;
  has(args: { sha256: string }): Promise<boolean>;
  /** Store a verified object (the platform hashes while writing; a mismatch stores nothing). */
  put(args: {
    sha256: string;
    size: number;
    body: ReadableStream<Uint8Array>;
  }): Promise<void>;
}

export interface SpeechLibraryService {
  list(): Promise<SpeechLibrary>;
  install(args: {
    entryId: string;
    userId: string;
    acknowledgeLicense?: boolean;
    variantId?: string;
    /** An entry with packs: the packs to add (the suggested ones when absent). */
    packIds?: readonly string[];
  }): Promise<void>;
  /** With `packIds`: remove only those packs (the last one removes the entry). */
  uninstall(args: {
    entryId: string;
    packIds?: readonly string[];
  }): Promise<void>;
  configureRemote(args: {
    entryId: string;
    userId: string;
    /** An omitted setting keeps its stored value. */
    settings: Partial<SpeechRemoteSettings>;
    /** Every call on behalf of a person passes it. */
    authorize?: AuthorizeSettings;
  }): Promise<void>;
  testRemote(args: {
    entryId: string;
    settings?: Partial<SpeechRemoteSettings>;
    /** Every call on behalf of a person passes it. */
    authorize?: AuthorizeSettings;
  }): Promise<ConnectionTestResult>;
  setPreferences(args: {
    tts?: SpeechEnginePreference;
    stt?: SpeechEnginePreference;
  }): Promise<void>;
  preferredEntry(args: {
    kind: "tts" | "stt";
    locale: string;
  }): Promise<string | undefined>;
  /** Resolved remote connection of an entry (the API key secret read), or undefined when none is saved. */
  connectionOf(args: {
    entryId: string;
  }): Promise<SpeechConnection | undefined>;
  /** The program of an installed engine entry on THIS pod, or undefined while it is not installed here. */
  programOf(args: { entryId: string }): Promise<SpeechProgram | undefined>;
  /**
   * Accept one pinned file an administrator uploaded (an air-gapped install).
   * Streams `body` into the shared storage, which verifies the pinned SHA-256
   * and size while writing; a mismatch stores nothing and throws.
   */
  acceptUpload(args: {
    entryId: string;
    sha256: string;
    contentLength: number | undefined;
    body: ReadableStream<Uint8Array>;
  }): Promise<{ stored: boolean }>;
  /** Absolute path of every `file` artifact (by artifact id) of an installed entry on THIS pod, or undefined while it is not ready here. */
  localFiles(args: {
    entryId: string;
  }): Promise<Record<string, string> | undefined>;
  /** Choose the voice a text to speech entry speaks with. */
  setVoice(args: { entryId: string; voiceId: string }): Promise<void>;
  /** The voice an entry speaks with now: the chosen one, else the entry's first. Undefined for an entry without voices. */
  selectedVoice(args: { entryId: string }): Promise<string | undefined>;
  /** Choose how fast a voice speaks (the selected voice when `voiceId` is absent). */
  setSpeed(args: {
    entryId: string;
    voiceId?: string;
    speed: number;
  }): Promise<void>;
  /** The speed set (or recommended) for a voice, the selected one when `voiceId` is absent; undefined for normal. */
  speedOf(args: {
    entryId: string;
    voiceId?: string;
    /** Of the text being spoken: a default speed may depend on it. */
    locale?: string;
  }): Promise<number | undefined>;
  /** Make this pod match the desired state. */
  reconcile(): Promise<void>;
  /** Boot + heartbeat + retry loop. Returns stop. */
  start(): () => void;
  shutdown(): Promise<void>;
  /** Whether the pod's local speech engines for the entries that exist are ready (job gating). */
  localEntryStates(): Promise<Record<string, PodEntryState["state"]>>;
}

/** The address a connection is made to: the vendor's own, the saved one, or the entry's default. */
const addressOf = ({
  entry,
  saved,
}: {
  entry: SpeechLibraryEntry;
  saved: string | undefined;
}): string | undefined =>
  entry.connection?.fixedBaseUrl ??
  (saved || entry.connection?.defaults?.baseUrl);

/** A connection as the check of who may send a secret where reads it. */
export const connectionSecretSchema = z.object({
  baseUrl: configString({ "x-destination": true }).optional(),
  apiKeySecretId: secret().optional(),
});

const referenceTo = (secretName: string) => `\${{ secrets.${secretName} }}`;

/** Refuse a connection the caller may not make with the API key secret in it. */
async function authorizeConnection({
  entry,
  stored,
  settings,
  authorize,
}: {
  entry: SpeechLibraryEntry;
  stored: SpeechRemoteSettings | null | undefined;
  settings: Partial<SpeechRemoteSettings>;
  authorize: AuthorizeSettings | undefined;
}): Promise<void> {
  const name = settings.apiKeySecretName;
  // A platform-managed secret has no name that parses, so it cannot be chosen.
  if (name && !secretNameSchema.safeParse(name).success) {
    throw new ORPCError("BAD_REQUEST", {
      message: "Choose the API key from your saved secrets.",
    });
  }
  await authorize?.({
    schema: connectionSecretSchema,
    stored: stored
      ? {
          baseUrl: addressOf({ entry, saved: stored.baseUrl }),
          ...(stored.apiKeySecretName
            ? { apiKeySecretId: referenceTo(stored.apiKeySecretName) }
            : {}),
        }
      : undefined,
    incoming: {
      baseUrl: addressOf({
        entry,
        saved: settings.baseUrl ?? stored?.baseUrl,
      }),
      ...(name === undefined
        ? {}
        : {
            apiKeySecretId: name ? referenceTo(name) : SECRET_CLEAR_SENTINEL,
          }),
    },
  });
}

export function createSpeechLibraryService({
  entries,
  store,
  voiceDir,
  podId,
  podLabel = hostname(),
  cpuCount,
  arch = process.arch,
  platform,
  reconcilerDeps,
  storage,
  engineProblem = async (_args) => {},
  providerNameOf = (_args) => {},
  testerOf = (_args) => {},
  speedRangeOf = (_args) => {},
  flowLanguages = async () => [],
  config,
  secretValue,
  emitChanged,
  log = () => {},
  now = Date.now,
}: {
  entries: () => readonly SpeechLibraryEntry[];
  store: LibraryStore;
  voiceDir: string;
  podId: string;
  podLabel?: string;
  cpuCount: () => number;
  arch?: string;
  platform: SpeechPlatform;
  reconcilerDeps: Omit<
    ReconcilerDeps,
    "report" | "forgetEntry" | "voiceDir" | "podId" | "platform"
  >;
  storage: StoragePort;
  /** Why the engine program of an entry is missing on this server (a build without it), if it is. */
  engineProblem?: (args: { entryId: string }) => Promise<string | undefined>;
  /** The display name of a call provider (for "Only with Twilio"), if it is installed. */
  providerNameOf?: (args: { providerId: string }) => string | undefined;
  /** The connection test a plugin registered for an entry, if any. */
  testerOf?: (args: {
    entryId: string;
  }) => NonNullable<SpeechLibraryRegisterArgs["testConnection"]> | undefined;
  /** The speed range of the entry's text to speech engine, if it can change its speed. */
  speedRangeOf?: (args: {
    entryId: string;
  }) => { min: number; max: number } | undefined;
  /** The languages the call flows use: what the suggested packs are for. */
  flowLanguages?: () => Promise<readonly string[]>;
  config: Pick<ConfigService, "get" | "set">;
  secretValue: (args: { name: string }) => Promise<string>;
  emitChanged: () => Promise<void>;
  log?: (message: string) => void;
  now?: () => number;
}): SpeechLibraryService {
  const entryOf = ({ entryId }: { entryId: string }): SpeechLibraryEntry => {
    const found = entries().find((entry) => entry.meta.id === entryId);
    if (!found)
      throw new ORPCError("NOT_FOUND", {
        message: `Unknown speech library entry "${entryId}".`,
      });
    return found;
  };
  let stopped = false;
  let running: Promise<void> | undefined;
  let rerun = false;

  const report: ReconcilerDeps["report"] = async ({ entryId, status }) => {
    await store
      .reportPod({
        podId,
        podLabel,
        entryId,
        status,
        cpuCores: cpuCount(),
        arch,
      })
      .catch(() => {});
  };

  async function heartbeat(): Promise<void> {
    if (stopped) return;
    await report({ entryId: POD_HEARTBEAT_ENTRY, status: { state: "ready" } });
  }

  async function reconcileOnce(): Promise<void> {
    const installs = await store.listInstalls();
    const local = installs.filter((row) => {
      const entry = entries().find(
        (candidate) => candidate.meta.id === row.entryId,
      );
      return (
        entry !== undefined &&
        entry.meta.setup === "install" &&
        entry.artifacts.length > 0
      );
    });
    const desired: DesiredEntry[] = local.map((row) => ({
      entryId: row.entryId,
      pins: row.pins,
      packs: packGroupsOf({
        packs: entries().find((entry) => entry.meta.id === row.entryId)?.packs,
        pins: row.pins,
      }),
    }));
    await reconcileSpeechEngines({
      deps: {
        ...reconcilerDeps,
        voiceDir,
        podId,
        platform,
        report,
        forgetEntry: ({ entryId }) => store.forgetPodEntry({ podId, entryId }),
      },
      desired,
    });
  }

  /** One pass at a time; a request during a pass runs one more pass after it. */
  function reconcile(): Promise<void> {
    if (running) {
      rerun = true;
      return running;
    }
    running = (async () => {
      do {
        rerun = false;
        await reconcileOnce().catch((error: unknown) =>
          log(`Speech library reconcile failed: ${extractErrorMessage(error)}`),
        );
      } while (rerun && !stopped);
    })().finally(() => {
      running = undefined;
    });
    return running;
  }

  async function preferences() {
    return (
      (await config.get({ id: PREFERENCES_ID, config: preferencesConfig })) ??
      EMPTY_PREFERENCES
    );
  }

  function podStateFor({
    row,
    pod,
    meta,
  }: {
    row: PodRow | undefined;
    pod: PodRow;
    meta: SpeechLibraryEntryMeta;
  }): SpeechLibraryPod {
    const issues = requirementIssues({
      meta,
      cpuCores: pod.cpuCores,
      arch: pod.arch,
    });
    return {
      label: pod.podLabel,
      thisServer: pod.podId === podId,
      state: row ? row.state : "not_installed",
      ...(row?.reason ? { reason: row.reason } : {}),
      ...(row?.state === "installing" && row.progress !== null
        ? { progress: row.progress }
        : {}),
      meetsRequirements: issues.length === 0,
      requirementIssues: issues,
    };
  }

  /** The pinned files of an entry, one per distinct checksum, with whether the shared storage holds them. */
  async function filesOf({
    entry,
    storageReady,
  }: {
    entry: SpeechLibraryEntry;
    storageReady: boolean;
  }): Promise<SpeechLibraryFile[]> {
    if (entry.meta.setup !== "install") return [];
    const labelOf = (artifactId: string) => {
      const variant = entry.variants?.find(
        (candidate) => candidate.artifactId === artifactId,
      );
      if (variant) return resolveText(variant.label);
      return (
        entry.packs?.find((pack) => pack.artifactIds.includes(artifactId))
          ?.label ?? unknownName({ thing: "speech entry" })
      );
    };
    const bySha = new Map<string, Omit<SpeechLibraryFile, "uploaded">>();
    for (const artifact of entry.artifacts) {
      for (const [platformId, source] of Object.entries(artifact.sources)) {
        const known = bySha.get(source.sha256);
        if (known) {
          known.platforms.push(platformId);
          continue;
        }
        bySha.set(source.sha256, {
          artifactId: artifact.id,
          label: labelOf(artifact.id),
          platforms: [platformId],
          url: source.url,
          sha256: source.sha256,
          size: source.size,
        });
      }
    }
    return Promise.all(
      [...bySha.values()].map(async (file) => ({
        ...file,
        uploaded: storageReady
          ? await storage.has({ sha256: file.sha256 }).catch(() => false)
          : false,
      })),
    );
  }

  /** The name of an entry ("Unknown speech entry" while the entry is unknown), for the lines that name what a variant needs. */
  const nameOfEntry = ({ entryId }: { entryId: string }) =>
    entries().find((candidate) => candidate.meta.id === entryId)?.meta.label ??
    unknownName({ thing: "speech entry" });

  /** The entries a variant needs that carry a license the administrator must acknowledge. */
  function restrictiveRequirements({
    variant,
  }: {
    variant: SpeechVariant | undefined;
  }): SpeechLibraryEntry[] {
    return (variant?.requiresEntries ?? [])
      .map((entryId) =>
        entries().find((candidate) => candidate.meta.id === entryId),
      )
      .filter(
        (required): required is SpeechLibraryEntry =>
          required !== undefined &&
          needsLicenseAcknowledgement({ licenses: required.meta.licenses }),
      );
  }

  /** The artifact ids an install of the entry holds, or would hold. */
  function pinnedIdsOf({
    entry,
    row,
  }: {
    entry: SpeechLibraryEntry;
    row: InstallRow | undefined;
  }): Set<string> {
    const pins =
      row?.pins ??
      pinsOf({
        entry,
        variantId: currentVariantOf({
          entry,
          pins: undefined,
          cpuCount: cpuCount(),
        })?.artifactId,
      });
    return new Set(pins.artifacts.map((artifact) => artifact.id));
  }

  function variantsOf({
    entry,
    row,
  }: {
    entry: SpeechLibraryEntry;
    row: InstallRow | undefined;
  }): SpeechLibraryVariant[] {
    const variants = entry.variants ?? [];
    const recommended = recommendedVariantOf({
      variants,
      cpuCount: cpuCount(),
    });
    const current = currentVariantOf({
      entry,
      pins: row?.pins,
      cpuCount: cpuCount(),
    });
    return variants.map((variant) => {
      const sizeBytes = variantSetOf({ variant }).reduce(
        (sum, id) =>
          sum +
          (entry.artifacts.find((candidate) => candidate.id === id)?.sources[
            platform
          ]?.size ?? 0),
        0,
      );
      const restrictive = restrictiveRequirements({ variant });
      return {
        id: variant.artifactId,
        label: resolveText(variant.label),
        description: resolveText(variant.description),
        sizeBytes,
        selected:
          row !== undefined && current?.artifactId === variant.artifactId,
        recommended: recommended?.artifactId === variant.artifactId,
        languages: variant.languages ?? null,
        requires: (variant.requiresEntries ?? []).map((entryId) =>
          nameOfEntry({ entryId }),
        ),
        notice: variant.notice ? resolveText(variant.notice) : null,
        licenseNotice:
          restrictive.length > 0
            ? restrictive
                .map((required) => required.meta.licenseNotice)
                .filter((notice): notice is string => notice !== undefined)
                .join(" ")
            : null,
      };
    });
  }

  /** The parts of an entry with packs: installed ones first, then suggested ones, each with every server's state. */
  function packsOf({
    entry,
    row,
    rows,
    pods,
    languages,
  }: {
    entry: SpeechLibraryEntry;
    row: InstallRow | undefined;
    rows: PodRow[];
    pods: PodRow[];
    languages: readonly string[];
  }): SpeechLibraryPack[] {
    const packs = entry.packs ?? [];
    const installed = new Set(installedPackIdsOf({ entry, pins: row?.pins }));
    const suggested = new Set(suggestedPackIds({ packs, languages }));
    return packs
      .map((pack) => ({
        id: pack.id,
        label: pack.label,
        languages: [...pack.languages],
        sizeBytes: pack.artifactIds.reduce(
          (sum, id) =>
            sum +
            (entry.artifacts.find((artifact) => artifact.id === id)?.sources[
              platform
            ]?.size ?? 0),
          0,
        ),
        installed: installed.has(pack.id),
        suggested: suggested.has(pack.id),
        servers: installed.has(pack.id)
          ? pods.map((pod) => {
              const report = rows.find((item) => item.podId === pod.podId)
                ?.packs?.[pack.id];
              return {
                label: pod.podLabel,
                thisServer: pod.podId === podId,
                state: report?.state ?? ("not_installed" as const),
                ...(report?.reason ? { reason: report.reason } : {}),
                ...(report?.progress === undefined
                  ? {}
                  : { progress: report.progress }),
              };
            })
          : [],
      }))
      .toSorted(
        (a, b) =>
          Number(b.installed) - Number(a.installed) ||
          Number(b.suggested) - Number(a.suggested) ||
          a.label.localeCompare(b.label),
      );
  }

  async function statusOf({
    entry,
    installs,
    podRows,
    pods,
    storageReady,
    voiceChoices,
    speeds,
    languages,
  }: {
    entry: SpeechLibraryEntry;
    installs: Map<string, InstallRow>;
    podRows: PodRow[];
    pods: PodRow[];
    storageReady: boolean;
    voiceChoices: Record<string, string>;
    speeds: Record<string, Record<string, number>>;
    languages: readonly string[];
  }): Promise<SpeechLibraryEntryStatus> {
    const { label, ...declared } = entry.meta;
    const meta: SpeechLibraryEntryMeta = { ...declared, name: label };
    const row = installs.get(meta.id);
    const local = meta.setup === "install";
    const rows = podRows.filter((candidate) => candidate.entryId === meta.id);
    // What one install downloads: the installed pins, else what an install would pick.
    const variant = currentVariantOf({
      entry,
      pins: row?.pins,
      cpuCount: cpuCount(),
    });
    const pinned =
      row?.pins ??
      pinsOf({
        entry,
        variantId: variant?.artifactId,
        packIds: suggestedPackIds({ packs: entry.packs ?? [], languages }),
      });
    const downloadBytes = pinned.artifacts.reduce(
      (sum, artifact) => sum + (artifact.sources[platform]?.size ?? 0),
      0,
    );
    const voices = voicesOf({
      entry,
      chosen: voiceChoices[meta.id],
      pinned: new Set(pinned.artifacts.map((artifact) => artifact.id)),
      speeds: speeds[meta.id],
    });
    return {
      // What the entry speaks follows the variant that is (or would be) installed.
      meta: variant?.languages
        ? { ...meta, languages: variant.languages }
        : meta,
      installed: row !== undefined,
      configured: row !== undefined,
      installedAt: row?.installedAt.toISOString() ?? null,
      licenseAcknowledgedAt: row?.licenseAcknowledgedAt?.toISOString() ?? null,
      licenseAcknowledgedBy: row?.licenseAcknowledgedBy ?? null,
      connection: entry.connection ?? null,
      onlyWithProviderName: meta.onlyWithProvider
        ? (providerNameOf({ providerId: meta.onlyWithProvider }) ?? null)
        : null,
      settings: settingsOf({ row }),
      voices,
      speedRange: speedRangeOf({ entryId: meta.id }) ?? null,
      speed:
        voices.find((voice) => voice.selected)?.speed ??
        speedSettingOf({ entry, speeds: speeds[meta.id], voiceId: undefined }) ??
        1,
      // Defaults that differ by language apply only until a speed is saved.
      speedByLanguage:
        voices.length === 0 &&
        speeds[meta.id]?.[SPEED_WITHOUT_VOICE] === undefined
          ? (entry.defaultSpeedByLanguage ?? {})
          : {},
      downloadBytes,
      variants: variantsOf({ entry, row }),
      packs: packsOf({ entry, row, rows, pods, languages }),
      files: await filesOf({ entry, storageReady }),
      ...(local ? await engineProblemOf({ entryId: meta.id }) : {}),
      pods: local
        ? pods.map((pod) =>
            podStateFor({
              row: rows.find((candidate) => candidate.podId === pod.podId),
              pod,
              meta,
            }),
          )
        : [],
    };
  }

  async function engineProblemOf({
    entryId,
  }: {
    entryId: string;
  }): Promise<{ engineProblem?: string }> {
    const problem = await engineProblem({ entryId }).catch(() => {});
    return problem === undefined ? {} : { engineProblem: problem };
  }

  /** The voice a speed belongs to: the named one, else the selected one (undefined: no voices). */
  async function speakingVoiceOf({
    entry,
    voiceId,
  }: {
    entry: SpeechLibraryEntry;
    voiceId: string | undefined;
  }): Promise<string | undefined> {
    const { voices } = await preferences();
    const offered = voicesOf({
      entry,
      chosen: voices[entry.meta.id],
      pinned: pinnedIdsOf({
        entry,
        row: await store.getInstall({ entryId: entry.meta.id }),
      }),
    });
    if (voiceId === undefined) {
      return offered.find((voice) => voice.selected)?.id;
    }
    if (!offered.some((voice) => voice.id === voiceId)) {
      throw new ORPCError("BAD_REQUEST", {
        message: `"${entry.meta.label}" has no voice "${voiceId}".`,
      });
    }
    return voiceId;
  }

  /**
   * What this server can use of an install: the wanted files, else (for speech
   * recognition, while another model is downloaded) the model installed before.
   * The stamp on disk says which variant that was. Not for voices: the chosen
   * voice may have no file in the old set.
   */
  async function pinsOnDisk({
    entryId,
    pins,
    platform: on,
  }: {
    entryId: string;
    pins: SpeechInstallPins;
    platform: NonNullable<SpeechPlatform>;
  }): Promise<SpeechInstallPins | undefined> {
    const entry = entries().find((candidate) => candidate.meta.id === entryId);
    const earlier =
      entry?.meta.kind === "stt"
        ? (entry.variants ?? []).map((variant) =>
            pinsOf({ entry, variantId: variant.artifactId }),
          )
        : [];
    for (const candidate of [pins, ...earlier]) {
      if (
        await isInstalledLocally({
          voiceDir,
          entryId,
          pins: candidate,
          platform: on,
        })
      )
        return candidate;
    }
    return undefined;
  }

  return {
    async list() {
      const [installRows, allRows, storageState, prefs, languages] = await Promise.all([
        store.listInstalls(),
        store.listPodRows({ now: new Date(now()) }),
        storage.state(),
        preferences(),
        flowLanguages().catch(() => []),
      ]);
      const installs = new Map(installRows.map((row) => [row.entryId, row]));
      const pods = allRows
        .filter((row) => row.entryId === POD_HEARTBEAT_ENTRY)
        .toSorted(
          (a, b) =>
            Number(b.podId === podId) - Number(a.podId === podId) ||
            a.podLabel.localeCompare(b.podLabel),
        );
      const statuses = await Promise.all(
        entries().map((entry) =>
          statusOf({
            entry,
            installs,
            podRows: allRows,
            pods,
            storageReady: storageState.state === "ready",
            voiceChoices: prefs.voices,
            speeds: prefs.speeds,
            languages,
          }),
        ),
      );
      return {
        entries: statuses,
        storage: storageState,
        preferences: { tts: prefs.tts, stt: prefs.stt },
        recommendedVoiceId: recommendedVoiceOf({ entries: entries() }),
        recommendedRecognitionId: recommendedRecognitionOf({
          entries: entries(),
        }),
      };
    },

    async install({
      entryId,
      userId,
      acknowledgeLicense,
      variantId,
      packIds,
    }) {
      const entry = entryOf({ entryId });
      if (entry.meta.setup !== "install") {
        throw new ORPCError("BAD_REQUEST", {
          message: `"${entry.meta.label}" is a connection, not an install. Configure it instead.`,
        });
      }
      const variants = entry.variants ?? [];
      const packs = entry.packs ?? [];
      const unknownPack = packIds?.find(
        (id) => !packs.some((pack) => pack.id === id),
      );
      if (unknownPack !== undefined) {
        throw new ORPCError("BAD_REQUEST", {
          message: `Unknown ${entry.meta.label} language pack "${unknownPack}".`,
        });
      }
      if (variants.length === 0 && variantId !== undefined) {
        throw new ORPCError("BAD_REQUEST", {
          message: `"${entry.meta.label}" has no variants to choose from.`,
        });
      }
      const chosen =
        variants.length === 0
          ? undefined
          : (variantId ??
            recommendedVariantOf({ variants, cpuCount: cpuCount() })
              ?.artifactId);
      if (
        chosen !== undefined &&
        !variants.some((variant) => variant.artifactId === chosen)
      ) {
        throw new ORPCError("BAD_REQUEST", {
          message: `Unknown ${entry.meta.label} variant "${chosen}".`,
        });
      }
      const variant = variants.find(
        (candidate) => candidate.artifactId === chosen,
      );
      // The entries the variant runs are installed with it.
      const required = (variant?.requiresEntries ?? []).map((requiredId) =>
        entryOf({ entryId: requiredId }),
      );
      const restrictive = needsLicenseAcknowledgement({
        licenses: entry.meta.licenses,
      });
      const restrictiveRequired = required.filter((candidate) =>
        needsLicenseAcknowledgement({ licenses: candidate.meta.licenses }),
      );
      if (
        (restrictive || restrictiveRequired.length > 0) &&
        acknowledgeLicense !== true
      ) {
        const notices = [
          ...(restrictive
            ? [entry.meta.licenseNotice ?? "see the license list"]
            : []),
          ...restrictiveRequired.map(
            (candidate) => candidate.meta.licenseNotice ?? candidate.meta.label,
          ),
        ];
        throw new ORPCError("BAD_REQUEST", {
          message: `${entry.meta.label} needs its license acknowledged before it is installed: ${notices.join(" ")}`,
        });
      }
      for (const requiredEntry of required) {
        if (requiredEntry.meta.setup !== "install") {
          throw new ORPCError("BAD_REQUEST", {
            message: `"${entry.meta.label}" needs "${requiredEntry.meta.label}", which is not an install.`,
          });
        }
        const already = await store.getInstall({
          entryId: requiredEntry.meta.id,
        });
        if (already) continue;
        const requiredRestrictive = needsLicenseAcknowledgement({
          licenses: requiredEntry.meta.licenses,
        });
        await store.upsertInstall({
          entryId: requiredEntry.meta.id,
          pins: pinsOf({
            entry: requiredEntry,
            variantId: recommendedVariantOf({
              variants: requiredEntry.variants ?? [],
              cpuCount: cpuCount(),
            })?.artifactId,
          }),
          settings: null,
          installedBy: userId,
          licenseAcknowledgedBy: requiredRestrictive ? userId : null,
          licenseAcknowledgedAt: requiredRestrictive ? new Date(now()) : null,
        });
      }
      if (packs.length > 0) {
        const added =
          packIds ??
          suggestedPackIds({
            packs,
            languages: await flowLanguages().catch(() => []),
          });
        await store.changeInstall({
          entryId,
          change: (current) => {
            const wanted = pinsOf({
              entry,
              packIds: [
                ...installedPackIdsOf({ entry, pins: current?.pins }),
                ...added,
              ],
            });
            // Files already pinned keep their pin, so nothing is downloaded again.
            const kept = new Map(
              current?.pins.artifacts.map((item) => [item.id, item]),
            );
            return {
              pins: {
                artifacts: wanted.artifacts.map(
                  (item) => kept.get(item.id) ?? item,
                ),
              },
              settings: null,
              installedBy: userId,
              licenseAcknowledgedBy: restrictive
                ? userId
                : (current?.licenseAcknowledgedBy ?? null),
              licenseAcknowledgedAt: restrictive
                ? new Date(now())
                : (current?.licenseAcknowledgedAt ?? null),
            };
          },
        });
        await emitChanged();
        void reconcile();
        return;
      }
      const existing = await store.getInstall({ entryId });
      await store.upsertInstall({
        entryId,
        pins: pinsOf({ entry, variantId: chosen }),
        settings: null,
        installedBy: userId,
        licenseAcknowledgedBy: restrictive ? userId : null,
        licenseAcknowledgedAt: restrictive
          ? new Date(now())
          : (existing?.licenseAcknowledgedAt ?? null),
      });
      await emitChanged();
      void reconcile();
    },

    async uninstall({ entryId, packIds }) {
      const target = entryOf({ entryId });
      if (packIds !== undefined) {
        const packs = target.packs ?? [];
        if (packs.length === 0) {
          throw new ORPCError("BAD_REQUEST", {
            message: `"${target.meta.label}" has no language packs.`,
          });
        }
        await store.changeInstall({
          entryId,
          change: (current) => {
            if (!current) return;
            const left = installedPackIdsOf({
              entry: target,
              pins: current.pins,
            }).filter((id) => !packIds.includes(id));
            if (left.length === 0) return;
            const keep = new Set(
              pinsOf({ entry: target, packIds: left }).artifacts.map(
                (item) => item.id,
              ),
            );
            return {
              ...current,
              pins: {
                artifacts: current.pins.artifacts.filter((item) =>
                  keep.has(item.id),
                ),
              },
            };
          },
        });
        await emitChanged();
        void reconcile();
        return;
      }
      // Another install whose variant runs this entry's program keeps it.
      const installed = await store.listInstalls();
      for (const row of installed) {
        const dependent = entries().find(
          (candidate) => candidate.meta.id === row.entryId,
        );
        if (!dependent || dependent.meta.id === entryId) continue;
        const using = currentVariantOf({
          entry: dependent,
          pins: row.pins,
          cpuCount: cpuCount(),
        });
        if (using?.requiresEntries?.includes(entryId)) {
          throw new ORPCError("BAD_REQUEST", {
            message: `"${dependent.meta.label}" (${resolveText(using.label)}) uses ${target.meta.label}. Switch it to another variant or uninstall it first.`,
          });
        }
      }
      await store.deleteInstall({ entryId });
      await emitChanged();
      void reconcile();
    },

    async configureRemote({
      entryId,
      userId,
      settings,
      authorize,
    }) {
      const entry = entryOf({ entryId });
      if (entry.meta.setup !== "self-hosted" && entry.meta.setup !== "cloud") {
        throw new ORPCError("BAD_REQUEST", {
          message: `"${entry.meta.label}" has no connection settings.`,
        });
      }
      // An entry with a fixed base URL (a vendor API): a caller cannot point it elsewhere with the vendor's key.
      const installed = await store.getInstall({ entryId });
      const stored = installed?.settings;
      const baseUrl =
        entry.connection?.fixedBaseUrl ?? settings.baseUrl ?? stored?.baseUrl;
      if (!baseUrl) {
        throw new ORPCError("BAD_REQUEST", {
          message: `Set the base URL of "${entry.meta.label}".`,
        });
      }
      await authorizeConnection({ entry, stored, settings, authorize });
      await store.upsertInstall({
        entryId,
        pins: { artifacts: [] },
        settings: {
          baseUrl,
          model: settings.model ?? stored?.model ?? "",
          voice: settings.voice ?? stored?.voice ?? "",
          apiKeySecretName:
            settings.apiKeySecretName === undefined
              ? (stored?.apiKeySecretName ?? null)
              : settings.apiKeySecretName,
        },
        installedBy: userId,
        licenseAcknowledgedBy: null,
        licenseAcknowledgedAt: null,
      });
      await emitChanged();
    },

    async connectionOf({ entryId }) {
      const row = await store.getInstall({ entryId });
      if (!row?.settings) return;
      const defaults = entries().find(
        (candidate) => candidate.meta.id === entryId,
      )?.connection?.defaults;
      return {
        baseUrl: row.settings.baseUrl || defaults?.baseUrl || "",
        model: row.settings.model || defaults?.model || "",
        voice: row.settings.voice || defaults?.voice || "",
        apiKey: row.settings.apiKeySecretName
          ? await secretValue({ name: row.settings.apiKeySecretName })
          : undefined,
      };
    },

    async programOf({ entryId }) {
      const entry = entries().find(
        (candidate) => candidate.meta.id === entryId,
      );
      if (!entry?.layout) return;
      return programOf({ voiceDir, entryId, layout: entry.layout });
    },

    async testRemote({ entryId, settings, authorize }) {
      const entry = entryOf({ entryId });
      const tester = testerOf({ entryId });
      const saved = await store.getInstall({ entryId });
      await authorizeConnection({
        entry,
        stored: saved?.settings,
        settings: settings ?? {},
        authorize,
      });
      const merged: Partial<SpeechRemoteSettings> = {
        ...saved?.settings,
        ...settings,
      };
      const defaults = entry.connection?.defaults;
      const baseUrl = addressOf({ entry, saved: merged.baseUrl });
      if (!tester) {
        return {
          ok: false,
          message: `"${entry.meta.label}" has no connection test.`,
        };
      }
      return runConnectionTest({
        test: async () => {
          if (!baseUrl)
            return { ok: false, message: "Enter the server's base URL first." };
          let apiKey: string | undefined;
          try {
            apiKey = merged.apiKeySecretName
              ? await secretValue({ name: merged.apiKeySecretName })
              : undefined;
          } catch (error) {
            return {
              ok: false,
              message: `The API key secret could not be read: ${extractErrorMessage(error)}`,
            };
          }
          return tester({
            connection: {
              baseUrl,
              model: merged.model || defaults?.model || "",
              voice: merged.voice || defaults?.voice || "",
              apiKey,
            },
          });
        },
      });
    },

    async setPreferences({ tts, stt }) {
      const current = await preferences();
      await config.set({
        id: PREFERENCES_ID,
        config: preferencesConfig,
        data: { ...current, tts: tts ?? current.tts, stt: stt ?? current.stt },
      });
      await emitChanged();
    },

    async preferredEntry({ kind, locale }) {
      const all = await preferences();
      const prefs = all[kind];
      const language = locale.toLowerCase().split(/[-_]/)[0] ?? "";
      return (
        prefs.byLocale[locale] ??
        prefs.byLocale[language] ??
        prefs.default ??
        undefined
      );
    },

    async acceptUpload({ entryId, sha256, contentLength, body }) {
      const entry = entryOf({ entryId });
      const cancel = () => void body.cancel().catch(() => {});
      const sources =
        entry.meta.setup === "install"
          ? entry.artifacts.flatMap((artifact) =>
              Object.values(artifact.sources),
            )
          : [];
      const pinned = sources.find((source) => source.sha256 === sha256);
      if (!pinned) {
        cancel();
        throw new ORPCError("NOT_FOUND", {
          message: `The checksum ${sha256.slice(0, 12)}... is not one of the files "${entry.meta.label}" pins. Upload a file from the list of that entry.`,
        });
      }
      if (contentLength !== undefined && contentLength !== pinned.size) {
        cancel();
        throw new ORPCError("BAD_REQUEST", {
          message: `This is not the right file: it has ${contentLength} bytes, not ${pinned.size}. Nothing was stored.`,
        });
      }
      const state = await storage.state();
      if (state.state !== "ready") {
        cancel();
        throw new ORPCError("PRECONDITION_FAILED", {
          message:
            state.message ??
            "Uploading needs a place for large files. An administrator sets one up under Storage in the settings first.",
        });
      }
      if (await storage.has({ sha256 })) {
        cancel();
        return { stored: false };
      }
      try {
        await storage.put({ sha256, size: pinned.size, body });
      } catch (error) {
        if (error instanceof StorageIntegrityError) {
          throw new ORPCError("BAD_REQUEST", {
            message:
              "This is not the right file: its checksum or size is different. Nothing was stored.",
          });
        }
        if (error instanceof StorageError)
          throw new ORPCError("PRECONDITION_FAILED", {
            message: error.message,
          });
        throw error;
      }
      await emitChanged();
      void reconcile();
      return { stored: true };
    },

    async localFiles({ entryId }) {
      if (!platform) return;
      const row = await store.getInstall({ entryId });
      if (!row) return;
      // Packs: whatever of the pinned files is here, so one pack being added never stops another.
      const entry = entries().find((candidate) => candidate.meta.id === entryId);
      if (entry?.packs) {
        const present = await installedFilesOf({ voiceDir, entryId });
        const pinned = new Set(row.pins.artifacts.map((item) => item.id));
        const usable = Object.entries(present).filter(([id]) => pinned.has(id));
        return usable.length === 0 ? undefined : Object.fromEntries(usable);
      }
      const pins = await pinsOnDisk({ entryId, pins: row.pins, platform });
      if (!pins) return;
      const root = entryDirOf({ voiceDir, entryId });
      return Object.fromEntries(
        pins.artifacts
          .filter((artifact) => artifact.kind === "file")
          .map((artifact) => [
            artifact.id,
            path.join(root, artifact.fileName ?? artifact.id),
          ]),
      );
    },

    async setVoice({ entryId, voiceId }) {
      const entry = entryOf({ entryId });
      const row = await store.getInstall({ entryId });
      const offered = voicesOf({
        entry,
        chosen: undefined,
        pinned: pinnedIdsOf({ entry, row }),
      });
      if (!offered.some((voice) => voice.id === voiceId)) {
        throw new ORPCError("BAD_REQUEST", {
          message: `"${entry.meta.label}" has no voice "${voiceId}".`,
        });
      }
      const current = await preferences();
      await config.set({
        id: PREFERENCES_ID,
        config: preferencesConfig,
        data: { ...current, voices: { ...current.voices, [entryId]: voiceId } },
      });
      await emitChanged();
    },

    async setSpeed({ entryId, voiceId, speed }) {
      const entry = entryOf({ entryId });
      const voice = await speakingVoiceOf({ entry, voiceId });
      const problem = speedProblem({
        name: entry.meta.label,
        range: speedRangeOf({ entryId }),
        speed,
      });
      if (problem) throw new ORPCError("BAD_REQUEST", { message: problem });
      const current = await preferences();
      await config.set({
        id: PREFERENCES_ID,
        config: preferencesConfig,
        data: {
          ...current,
          speeds: {
            ...current.speeds,
            [entryId]: {
              ...current.speeds[entryId],
              [voice ?? SPEED_WITHOUT_VOICE]: speed,
            },
          },
        },
      });
      await emitChanged();
    },

    async speedOf({ entryId, voiceId, locale }) {
      const entry = entries().find(
        (candidate) => candidate.meta.id === entryId,
      );
      if (!entry) return;
      const { speeds } = await preferences();
      return speedSettingOf({
        entry,
        speeds: speeds[entryId],
        voiceId: voiceId ?? (await speakingVoiceOf({ entry, voiceId })),
        locale,
      });
    },

    async selectedVoice({ entryId }) {
      const entry = entries().find(
        (candidate) => candidate.meta.id === entryId,
      );
      if (!entry) return;
      const { voices } = await preferences();
      const row = await store.getInstall({ entryId });
      return voicesOf({
        entry,
        chosen: voices[entryId],
        pinned: pinnedIdsOf({ entry, row }),
      }).find((voice) => voice.selected)?.id;
    },

    reconcile,

    start() {
      stopped = false;
      void heartbeat().then(() => reconcile());
      const beat = setInterval(() => void heartbeat(), HEARTBEAT_MS);
      const retry = setInterval(() => void reconcile(), RETRY_MS);
      beat.unref();
      retry.unref();
      return () => {
        clearInterval(beat);
        clearInterval(retry);
      };
    },

    async shutdown() {
      stopped = true;
      await store.forgetPod({ podId }).catch(() => {});
    },

    async localEntryStates() {
      const all = await store.listPodRows({ now: new Date(now()) });
      const rows = all.filter((row) => row.podId === podId);
      return Object.fromEntries(rows.map((row) => [row.entryId, row.state]));
    },
  };
}
