import { extractErrorMessage, resolveText } from "@checkstack/common";
import type { EditorSavePart } from "@checkstack/healthcheck-common";

/** Outcome of saving one registered editor part. */
export type EditorPartSaveResult =
  | { id: string; label: string; ok: true }
  | { id: string; label: string; ok: false; error: string };

/** Registered parts by id, in registration order. */
export type EditorPartRegistry = ReadonlyMap<string, EditorSavePart>;

export const emptyEditorPartRegistry: EditorPartRegistry = new Map();

/**
 * Add (or replace, by id) a part. Replacing keeps the part's original
 * position so the result list order stays stable while a section re-registers.
 */
export function withPart({
  registry,
  part,
}: {
  registry: EditorPartRegistry;
  part: EditorSavePart;
}): EditorPartRegistry {
  const next = new Map(registry);
  next.set(part.id, part);
  return next;
}

/**
 * Remove a part, but only when the registered entry is still `part` itself: a
 * stale unregister (from an older registration of the same id) must never
 * drop the newer one.
 */
export function withoutPart({
  registry,
  part,
}: {
  registry: EditorPartRegistry;
  part: EditorSavePart;
}): EditorPartRegistry {
  if (registry.get(part.id) !== part) return registry;
  const next = new Map(registry);
  next.delete(part.id);
  return next;
}

/** The parts that hold unsaved changes, in registration order. */
export function dirtyParts({
  registry,
}: {
  registry: EditorPartRegistry;
}): EditorSavePart[] {
  return [...registry.values()].filter((part) => part.dirty);
}

const SAVE_FAILED = "Could not save";

function errorMessage({ error }: { error: unknown }): string {
  return extractErrorMessage(error, SAVE_FAILED) || SAVE_FAILED;
}

/**
 * Save every dirty part against `configurationId`. Parts save in parallel and
 * independently: one failure never stops the others. Results keep the
 * registration order so the page can list them predictably.
 */
export async function saveDirtyParts({
  parts,
  configurationId,
}: {
  parts: readonly EditorSavePart[];
  configurationId: string;
}): Promise<EditorPartSaveResult[]> {
  const settled = await Promise.allSettled(
    parts.filter((part) => part.dirty).map(async (part) => {
      await part.save({ configurationId });
      return part;
    }),
  );
  const dirty = parts.filter((part) => part.dirty);
  return settled.map((outcome, index): EditorPartSaveResult => {
    const part = dirty[index];
    if (outcome.status === "fulfilled") {
      return { id: part.id, label: resolveText(part.label), ok: true };
    }
    return {
      id: part.id,
      label: resolveText(part.label),
      ok: false,
      error: errorMessage({ error: outcome.reason }),
    };
  });
}
