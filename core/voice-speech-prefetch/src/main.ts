/**
 * `bun run core/voice-speech-prefetch/src/main.ts [entry-id ...]`
 *
 * Installs the speech library's engines and models into this pod's data volume
 * once and exits: an init container, so the app starts with everything already
 * on disk. It runs the SAME reconciler as the app, with the same infrastructure
 * built from the database: the outbound network settings (mirror rules, proxy,
 * trusted certificates), the shared `voice-speech` storage (a file the app or
 * an upload already stored is pulled from there, not downloaded again) and the
 * download lease. Every installed entry is handled, whisper models included;
 * name entries to restrict it.
 *
 * Environment (the same values the app pod has):
 * - DATABASE_URL            required; the platform's Postgres.
 * - ENCRYPTION_MASTER_KEY   required when settings hold encrypted values
 *   (a proxy with credentials, an S3 secret key, mirror credentials), plus
 *   ENCRYPTION_MASTER_KEY_PREVIOUS while a key rotation is in progress.
 * - CHECKSTACK_DATA_DIR     the data volume; must be the SAME volume the app mounts.
 *
 * Exit code: 0 every entry is ready (or nothing is installed), 1 an entry
 * failed, 2 the command could not start.
 */
import { espeakEntry } from "@checkstack/speech-espeak-backend";
import { fliteEntry } from "@checkstack/speech-flite-backend";
import { NEURAL_ENTRIES } from "@checkstack/speech-neural-backend";
import { tinyasrEntry } from "@checkstack/speech-tinyasr-backend";
import { whisperEntry } from "@checkstack/speech-whisper-backend";
import {
  desiredFromInstalls,
  resolveVoiceDir,
  runPrefetch,
} from "@checkstack/voice-backend/library";
import { extractErrorMessage } from "@checkstack/common";
import {
  currentSpeechPlatform,
  type SpeechLibraryEntry,
  type SpeechPlatform,
} from "@checkstack/voice-backend-api";
import { openPrefetchRuntime, type PrefetchRuntime } from "./runtime";

export const USAGE =
  "Usage: bun run core/voice-speech-prefetch/src/main.ts [entry-id ...]\n" +
  "Environment: DATABASE_URL (required), ENCRYPTION_MASTER_KEY, CHECKSTACK_DATA_DIR.";

/**
 * The engines whose pinned artifacts the init container can install. Entries of
 * a plugin this command does not list are installed by the app at its own start
 * (the library is open: any plugin may add entries).
 */
export const PREFETCH_ENTRIES: readonly SpeechLibraryEntry[] = [
  fliteEntry,
  espeakEntry,
  whisperEntry,
  tinyasrEntry,
  ...NEURAL_ENTRIES,
];

export interface MainOptions {
  args: string[];
  env: Record<string, string | undefined>;
  log?: (message: string) => void;
  /** The catalog to resolve installed entries against (default: the entries of the engine plugins listed in {@link PREFETCH_ENTRIES}). */
  entries?: readonly SpeechLibraryEntry[];
  /** The artifact platform to install for (default: this process). */
  platform?: SpeechPlatform;
  /** A test seam: builds the runtime (the database and platform services). */
  open?: (args: {
    connectionString: string;
    log: (message: string) => void;
  }) => Promise<PrefetchRuntime>;
}

/** Returns the process exit code. */
export async function main({
  args,
  env,
  log = (message) => console.log(message),
  entries = PREFETCH_ENTRIES,
  open = openPrefetchRuntime,
  platform = currentSpeechPlatform(),
}: MainOptions): Promise<number> {
  const connectionString = env.DATABASE_URL;
  if (!connectionString) {
    log(
      `DATABASE_URL is not set: the prefetch reads the install list and the network settings from the platform's database.\n${USAGE}`,
    );
    return 2;
  }
  const only = args.filter((arg) => !arg.startsWith("-"));
  let runtime: PrefetchRuntime;
  try {
    runtime = await open({ connectionString, log });
  } catch (error) {
    log(`Could not start: ${extractErrorMessage(error)}`);
    return 2;
  }
  try {
    const { desired, unknown } = await desiredFromInstalls({
      store: runtime.store,
      entries,
      only,
    });
    for (const entryId of unknown) {
      log(
        `${entryId}: installed by a plugin this command does not load; the app installs it at its own start.`,
      );
    }
    if (desired.length === 0) {
      log(
        "No local speech engine or model is installed in the library: nothing to prefetch.",
      );
      return 0;
    }
    const result = await runPrefetch({
      desired,
      deps: {
        ...runtime.infrastructure,
        voiceDir: resolveVoiceDir({ env }),
        platform,
        log,
      },
      log,
    });
    log(
      `Prefetch finished: ${result.ready.length} ready, ${result.failed.length} failed.`,
    );
    return result.failed.length === 0 ? 0 : 1;
  } catch (error) {
    log(`The prefetch failed: ${extractErrorMessage(error)}`);
    return 2;
  } finally {
    await runtime.close();
  }
}

if (import.meta.main) {
  process.exitCode = await main({
    args: process.argv.slice(2),
    env: process.env,
  });
}
