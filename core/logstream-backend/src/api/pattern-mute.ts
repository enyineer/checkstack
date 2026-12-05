/**
 * Pure pattern-mute logic for the API: how a `log_patterns` row's `muted_*`
 * columns map to the `LogPattern.mute` DTO, and how a `setPatternMuted`
 * request turns into a column update plus the engine/event payload. Kept IO-free
 * so the mute semantics (active vs expired, unmute clears the record, expiry
 * must be in the future) are pinned by unit tests.
 */

import type { Actor } from "@checkstack/common";
import {
  isMuteActive,
  validateMuteExpiry,
  type PatternMute,
  type SetPatternMuted,
} from "@checkstack/logstream-common";
import type { EngineMute } from "../drain/engine";

/** The `log_patterns` mute columns. */
export interface PatternMuteColumns {
  mutedAt: Date | null;
  mutedBy: Actor | null;
  mutedReason: string | null;
  mutedUntil: Date | null;
}

/**
 * The ACTIVE mute recorded on a row, or null when the pattern alerts normally:
 * never muted, unmuted, or its expiry has passed (an expired mute is reported
 * as no mute - it no longer affects alerting).
 */
export function mapPatternMute({
  row,
  now,
}: {
  row: PatternMuteColumns;
  now: Date;
}): PatternMute | null {
  if (!row.mutedAt || !row.mutedBy) return null;
  if (!isMuteActive({ until: row.mutedUntil, now })) return null;
  return {
    mutedAt: row.mutedAt,
    mutedBy: row.mutedBy,
    reason: row.mutedReason,
    until: row.mutedUntil,
  };
}

export type PlanPatternMuteResult =
  | { ok: false; message: string }
  | {
      ok: true;
      /** The column values to write. Unmute clears every mute column. */
      columns: PatternMuteColumns;
      /** The engine / patterns-changed payload (null = unmuted). */
      engineMute: EngineMute | null;
    };

/**
 * Plan a mute/unmute. Muting records who, when, the optional reason and the
 * optional expiry (re-muting replaces them); unmuting clears the record. An
 * expiry must lie in the future.
 */
export function planPatternMute({
  input,
  actor,
  now,
}: {
  input: Pick<SetPatternMuted, "muted" | "reason" | "until">;
  actor: Actor;
  now: Date;
}): PlanPatternMuteResult {
  if (!input.muted) {
    return {
      ok: true,
      columns: {
        mutedAt: null,
        mutedBy: null,
        mutedReason: null,
        mutedUntil: null,
      },
      engineMute: null,
    };
  }
  const expiryError = validateMuteExpiry({ until: input.until, now });
  if (expiryError) return { ok: false, message: expiryError };
  const reason = input.reason && input.reason.length > 0 ? input.reason : null;
  const until = input.until ?? null;
  return {
    ok: true,
    columns: {
      mutedAt: now,
      mutedBy: actor,
      mutedReason: reason,
      mutedUntil: until,
    },
    engineMute: { untilMs: until ? until.getTime() : null },
  };
}
