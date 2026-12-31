import { z } from "zod";

/**
 * A tip banner appears only after two answers arrive (the caller's access to
 * what it suggests, and the list of tips they dismissed). Mounted late, it
 * pushes the page content below it down. To keep that from happening, each
 * banner remembers the height it LAST took on this device (0 when it was
 * dismissed or not for this reader) and reserves exactly that space while
 * the answers load, so the answer lands with nothing moving.
 *
 * UI state of this browser only (never a source of truth), so it lives in
 * `localStorage`. A first visit has no hint and reserves nothing.
 */
export const TIP_HEIGHT_HINTS_KEY = "checkstack.tips.height-hints";

const hintsSchema = z.record(z.string(), z.number().nonnegative());

function readAll({ storage }: { storage: Pick<Storage, "getItem"> }) {
  try {
    const raw = storage.getItem(TIP_HEIGHT_HINTS_KEY);
    if (raw === null) return {};
    const parsed = hintsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

function defaultStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** The height (px) the banner took last time; undefined when never seen. */
export function readTipHeightHint({
  tipId,
  storage = defaultStorage(),
}: {
  tipId: string;
  storage?: Pick<Storage, "getItem">;
}): number | undefined {
  if (!storage) return undefined;
  return readAll({ storage })[tipId];
}

/** Remember the height the banner takes now (0 when it renders nothing). */
export function writeTipHeightHint({
  tipId,
  height,
  storage = defaultStorage(),
}: {
  tipId: string;
  height: number;
  storage?: Pick<Storage, "getItem" | "setItem">;
}): void {
  if (!storage) return;
  const rounded = Math.max(0, Math.round(height));
  const all = readAll({ storage });
  if (all[tipId] === rounded) return;
  try {
    storage.setItem(
      TIP_HEIGHT_HINTS_KEY,
      JSON.stringify({ ...all, [tipId]: rounded }),
    );
  } catch {
    // Storage full or blocked: the hint is only an optimization.
  }
}
