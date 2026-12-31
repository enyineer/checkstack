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
import { z } from "zod";

const SIGNAL_GLOBS = [
  "core/*-common/src/*.ts",
  "plugins/*-common/src/*.ts",
];

type DeclaredSignal = { id: string; pluginId: string; payloadSchema: z.ZodType };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSignal(
  value: Record<string, unknown>,
): value is DeclaredSignal {
  return (
    typeof value["id"] === "string" &&
    typeof value["pluginId"] === "string" &&
    "payloadSchema" in value &&
    value["payloadSchema"] instanceof z.ZodType
  );
}

/** Every signal the `*-common` packages declare, once per id. */
export async function loadSignals(): Promise<DeclaredSignal[]> {
  const files: string[] = [];
  for (const pattern of SIGNAL_GLOBS) {
    for await (const file of new Glob(pattern).scan(".")) {
      if (!file.endsWith(".test.ts") && !file.endsWith(".d.ts")) {
        files.push(file);
      }
    }
  }
  files.sort();
  const signals = new Map<string, DeclaredSignal>();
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
      if (isRecord(value) && isSignal(value)) signals.set(value.id, value);
    }
  }
  return [...signals.values()];
}

export async function snapshotSignalIds(): Promise<string[]> {
  const signals = await loadSignals();
  return signals.map(({ id }) => id).toSorted();
}

if (import.meta.main) {
  const ids = await snapshotSignalIds();
  await Bun.write(
    "scripts/persisted-ids.signals.snapshot.json",
    `${JSON.stringify({ signalIds: ids }, undefined, 2)}\n`,
  );
  console.log(`Wrote ${ids.length} signal ids.`);
}
