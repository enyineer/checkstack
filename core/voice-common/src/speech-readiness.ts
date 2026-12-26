import type { SpeechLibraryEntryStatus } from "./speech-library";

/**
 * Whether calls can speak: the ONE decision shared by the backend (which
 * refuses to activate a provider without a voice) and the frontend (which shows
 * the "Install a voice" step). Checkstack vendors no speech engine, so a voice
 * is always something an administrator installed or connected.
 *
 * A text-to-speech engine counts when it is
 * - a local install that is Ready on at least one server (a pod that takes calls
 *   reports through the same per-pod status the library shows), or
 * - a connection (self-hosted server, cloud API) that is saved.
 */

export const SPEECH_READINESS_STATES = [
  "ready_local",
  "ready_remote",
  "installing",
  "failed",
  "no_engine",
] as const;
export type SpeechReadinessState = (typeof SPEECH_READINESS_STATES)[number];

export interface SpeechReadiness {
  state: SpeechReadinessState;
  /** Calls that speak with the platform's own engines may be activated. */
  canActivate: boolean;
  /** Entries that can speak right now (local Ready first, then connections). */
  readyEntryIds: string[];
  /** Installed entries still downloading or waiting for a server. */
  installingEntryIds: string[];
  failed: { entryId: string; name: string; reason: string }[];
  /** One sentence for the administrator: why activation is blocked, or what is ready. */
  message: string;
}

/** No path: the screens that show it link to the Voices section themselves. */
export const INSTALL_VOICE_MESSAGE =
  "Calls have no voice yet. Install one first, or connect a speech server or a cloud service.";

const speaks = (entry: SpeechLibraryEntryStatus): boolean =>
  entry.meta.kind === "tts" || entry.meta.kind === "both";

/** A local engine that can speak: installed and Ready on at least one server. */
function isReadyLocal(entry: SpeechLibraryEntryStatus): boolean {
  return (
    entry.meta.setup === "install" &&
    speaks(entry) &&
    entry.installed &&
    entry.pods.some((pod) => pod.state === "ready")
  );
}

/** A saved connection to a speech server or a cloud API. */
function isReadyRemote(entry: SpeechLibraryEntryStatus): boolean {
  return (
    (entry.meta.setup === "self-hosted" || entry.meta.setup === "cloud") &&
    speaks(entry) &&
    entry.configured
  );
}

export function evaluateSpeechReadiness({
  entries,
}: {
  entries: readonly SpeechLibraryEntryStatus[];
}): SpeechReadiness {
  const local = entries.filter((entry) => isReadyLocal(entry));
  const remote = entries.filter((entry) => isReadyRemote(entry));
  const pending = entries.filter(
    (entry) =>
      entry.meta.setup === "install" &&
      speaks(entry) &&
      entry.installed &&
      !isReadyLocal(entry) &&
      // Installed, no server failed or every server that reports is still working: it is on its way.
      !(
        entry.pods.length > 0 &&
        entry.pods.every(
          (pod) => pod.state === "failed" || pod.state === "not_installed",
        ) &&
        entry.pods.some((pod) => pod.state === "failed")
      ),
  );
  const failed = entries
    .filter(
      (entry) =>
        entry.meta.setup === "install" &&
        speaks(entry) &&
        entry.installed &&
        !isReadyLocal(entry) &&
        !pending.includes(entry),
    )
    .map((entry) => ({
      entryId: entry.meta.id,
      name: entry.meta.name,
      reason:
        entry.pods.find((pod) => pod.state === "failed")?.reason ??
        "The installation failed on every server.",
    }));
  const readyEntryIds = [...local, ...remote].map((entry) => entry.meta.id);
  const installingEntryIds = pending.map((entry) => entry.meta.id);

  if (local.length > 0) {
    return {
      state: "ready_local",
      canActivate: true,
      readyEntryIds,
      installingEntryIds,
      failed,
      message: `${local[0]?.meta.name ?? "A voice"} is installed and ready.`,
    };
  }
  if (remote.length > 0) {
    return {
      state: "ready_remote",
      canActivate: true,
      readyEntryIds,
      installingEntryIds,
      failed,
      message: `${remote[0]?.meta.name ?? "A speech server"} is connected.`,
    };
  }
  if (pending.length > 0) {
    return {
      state: "installing",
      canActivate: false,
      readyEntryIds,
      installingEntryIds,
      failed,
      message: `${pending[0]?.meta.name ?? "The voice"} is still installing. Voice calls can be activated once it is ready.`,
    };
  }
  if (failed.length > 0) {
    return {
      state: "failed",
      canActivate: false,
      readyEntryIds,
      installingEntryIds,
      failed,
      message: `${failed[0]?.name ?? "The voice"} could not be installed: ${failed[0]?.reason ?? "unknown error"} Try the install again, or choose another voice.`,
    };
  }
  return {
    state: "no_engine",
    canActivate: false,
    readyEntryIds,
    installingEntryIds,
    failed,
    message: INSTALL_VOICE_MESSAGE,
  };
}

export interface UninstallDecision {
  allowed: boolean;
  message?: string;
}

/**
 * Removing an entry is blocked when it is the last engine that can speak while a
 * provider that uses the platform's speech is active: calls would go silent.
 * Removing anything that is not ready (failed, still installing, a speech-to-text
 * engine, an unknown id) is always allowed.
 */
export function evaluateSpeechUninstall({
  entries,
  entryId,
  activeProviderUsesPlatformSpeech,
}: {
  entries: readonly SpeechLibraryEntryStatus[];
  entryId: string;
  activeProviderUsesPlatformSpeech: boolean;
}): UninstallDecision {
  if (!activeProviderUsesPlatformSpeech) return { allowed: true };
  const target = entries.find((entry) => entry.meta.id === entryId);
  if (!target || !(isReadyLocal(target) || isReadyRemote(target)))
    return { allowed: true };
  const others = evaluateSpeechReadiness({
    entries: entries.filter((entry) => entry.meta.id !== entryId),
  });
  if (others.canActivate) return { allowed: true };
  return {
    allowed: false,
    message: `${target.meta.name} is the only working voice, and calls speak with it. Install or connect another voice first, or choose a different phone provider.`,
  };
}
