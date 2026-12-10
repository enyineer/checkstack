/**
 * Dumps every signal id declared by the `*-common` packages. Signal ids travel
 * over the WebSocket and key the frontend's invalidation, so they must never
 * change by accident: `persisted-ids.test.ts` compares this output with the
 * committed snapshot.
 *
 * Regenerate (only for a deliberate, coordinated change):
 * `bun run scripts/persisted-ids-signals.ts`.
 */
import { Glob } from "bun";

const SIGNAL_GLOBS = [
  "core/*-common/src/*.ts",
  "plugins/*-common/src/*.ts",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSignal(
  value: Record<string, unknown>,
): value is { id: string; pluginId: string; payloadSchema: unknown } {
  return (
    typeof value["id"] === "string" &&
    typeof value["pluginId"] === "string" &&
    "payloadSchema" in value &&
    typeof value["payloadSchema"] === "object"
  );
}

export async function snapshotSignalIds(): Promise<string[]> {
  const files: string[] = [];
  for (const pattern of SIGNAL_GLOBS) {
    for await (const file of new Glob(pattern).scan(".")) {
      if (!file.endsWith(".test.ts") && !file.endsWith(".d.ts")) {
        files.push(file);
      }
    }
  }
  files.sort();
  const ids = new Set<string>();
  for (const file of files) {
    let mod: Record<string, unknown>;
    try {
      mod = (await import(`../${file}`)) as Record<string, unknown>;
    } catch {
      // A module that needs a browser or a native binding at import time
      // cannot declare a backend signal.
      continue;
    }
    for (const value of Object.values(mod)) {
      if (isRecord(value) && isSignal(value)) ids.add(value.id);
    }
  }
  return [...ids].toSorted();
}

if (import.meta.main) {
  const ids = await snapshotSignalIds();
  await Bun.write(
    "scripts/persisted-ids.signals.snapshot.json",
    `${JSON.stringify({ signalIds: ids }, undefined, 2)}\n`,
  );
  console.log(`Wrote ${ids.length} signal ids.`);
}
