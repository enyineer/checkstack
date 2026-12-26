import { isNavAnchor } from "@checkstack/frontend-api";

/** How long the highlight watches for an anchor the page is still rendering. */
export const GIVE_UP_AFTER_MS = 5000;
/**
 * After "Show me where" the person is waiting for an answer: the page is
 * already rendered, only the drawer animation and a lazy chunk are pending,
 * so "not here" is reported sooner.
 */
export const EXPLICIT_GIVE_UP_AFTER_MS = 2000;

/** Whether the shell can still bring the anchored element into view. */
export type AnchorStatus = "found" | "missing";

/** The give-up delay for an automatic or an explicit ("Show me where") look. */
export function giveUpDelay({ explicit }: { explicit: boolean }): number {
  return explicit ? EXPLICIT_GIVE_UP_AFTER_MS : GIVE_UP_AFTER_MS;
}

/**
 * Whether to ask the shell to reveal the anchor: only on an explicit request,
 * only for a navigation entry (a folded group or a closed drawer hides it),
 * only when it is not already visible, and once per request. An automatic look
 * (a step merely became active) never opens the drawer on its own. Pure.
 */
export function shouldRequestReveal({
  anchor,
  found,
  explicit,
  alreadyRequested,
}: {
  anchor: string;
  found: boolean;
  explicit: boolean;
  alreadyRequested: boolean;
}): boolean {
  return explicit && !found && !alreadyRequested && isNavAnchor({ anchor });
}

/** Whether two boxes are the same (used to detect a settled animation). */
export function sameBox({
  a,
  b,
}: {
  a: { top: number; left: number; width: number; height: number };
  b: { top: number; left: number; width: number; height: number };
}): boolean {
  return (
    a.top === b.top &&
    a.left === b.left &&
    a.width === b.width &&
    a.height === b.height
  );
}

/** Frames of an unchanged box after which a slide-in can be considered settled. */
export const SETTLED_FRAMES = 3;
/**
 * The least time the ring keeps following an entry before it may stop. A
 * drawer's slide-in is 300ms, but on a busy machine its animation does not
 * start for several frames: the entry then sits at its start position for
 * more than `SETTLED_FRAMES` frames and would wrongly count as "stopped",
 * leaving the ring behind off screen.
 */
export const MIN_SETTLE_MS = 500;
/** Upper bound on the time spent waiting for a slide-in to settle. */
export const MAX_SETTLE_MS = 2500;

/**
 * Whether the ring keeps following the entry after a frame: until its box
 * held still for `SETTLED_FRAMES` frames AND `MIN_SETTLE_MS` passed since the
 * look began, and never past `MAX_SETTLE_MS`. Pure.
 */
export function shouldKeepSettling({
  stillFrames,
  elapsedMs,
}: {
  stillFrames: number;
  elapsedMs: number;
}): boolean {
  if (elapsedMs >= MAX_SETTLE_MS) return false;
  return stillFrames < SETTLED_FRAMES || elapsedMs < MIN_SETTLE_MS;
}
