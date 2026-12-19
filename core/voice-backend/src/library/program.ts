import { stat } from "node:fs/promises";
import path from "node:path";
import type {
  SpeechEngineLayout,
  SpeechProgram,
} from "@checkstack/voice-backend-api";
import { entryDirOf } from "./reconciler";

/**
 * The program of an engine the speech library installed, for the engine plugin
 * that runs it. It lives in `<dataDir>/voice/engines/<entry>/`, was extracted
 * without root and is run as a subprocess (an argument array, never a shell)
 * with its own library directories on `LD_LIBRARY_PATH` and NOTHING else of the
 * host's environment except `PATH` and a temp `HOME`.
 */

function environmentOf({
  root,
  layout,
}: {
  root: string;
  layout: SpeechEngineLayout;
}): Record<string, string> {
  const libs = layout.libraryDirs.map((dir) => path.join(root, dir)).join(":");
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: process.env.TMPDIR ?? "/tmp",
    LD_LIBRARY_PATH: libs,
  };
  for (const [name, relative] of Object.entries(layout.envPaths))
    env[name] = path.join(root, relative);
  return env;
}

/** The installed program of an entry on this server, or undefined while its binary is not there. */
export async function programOf({
  voiceDir,
  entryId,
  layout,
}: {
  voiceDir: string;
  entryId: string;
  layout: SpeechEngineLayout;
}): Promise<SpeechProgram | undefined> {
  const root = entryDirOf({ voiceDir, entryId });
  const command = path.join(root, layout.binary);
  const present = await stat(command).then(
    (info) => info.isFile() && info.size > 0,
    () => false,
  );
  return present
    ? { command, env: environmentOf({ root, layout }) }
    : undefined;
}
