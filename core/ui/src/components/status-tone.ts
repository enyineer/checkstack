/**
 * Colorblind-safe status tones, shared across every plugin that presents a
 * status pill (incidents, maintenance, ...). Status is carried by a glyph and a
 * word (`StatusPill` / `StatusBadge`), so it never reads by colour alone.
 *
 * This module is intentionally DOM-free (no React import) so pure presentation
 * logic - e.g. an incident plugin's `badges.logic.ts` - can consume the tones
 * without pulling React into its test process. For classes, map a tone to its
 * Porcelain status kind with {@link pillToneKind} and read `statusKindStyles`.
 *
 * Tones:
 * - `ok` / `warn` / `down` - the luminance-separated triad.
 * - `unknown` - a neutral grey for genuinely unknown / inert states.
 * - `info` - OUTSIDE the ok/warn/down ladder, for states that are neither good,
 *   bad, nor unknown (e.g. a scheduled maintenance window); it renders neutral.
 *
 * ## At most ONE coloured dimension per row
 *
 * A record often carries two: an URGENCY (severity, impact - "how bad is
 * this") and a LIFECYCLE (status, state - "where is it in its process").
 * Colouring both puts two competing scales on one line, where a red
 * "Investigating" beside an amber "Major" reads as a contradiction rather than
 * as two independent facts. So:
 *
 * - A domain with BOTH gives hue to the urgency - the pill, the row's leading
 *   dot, the card's accent stripe - and states the lifecycle in words on a
 *   NEUTRAL pill (`bg-muted text-muted-foreground`, no dot: with no hue to
 *   encode, a grey dot adds nothing). Incidents and announcements are both this
 *   shape, and the public status page has always rendered incidents this way.
 * - A domain with only ONE dimension gives it the hue. Maintenance has no
 *   severity, so its lifecycle is coloured and drives the row accent - nothing
 *   competes with it. The same goes for health checks, SLOs and gitops syncs.
 *
 * The AGGREGATE view is the exception: a stat card that IS a lifecycle bucket
 * (the announcements strip) is coloured by lifecycle, because there is no
 * urgency on a count to compete with.
 */
export type StatusPillTone = "ok" | "warn" | "down" | "unknown" | "info";

/**
 * The NEUTRAL treatment: the deliberate absence of a tone, for a state read
 * from its label alone.
 *
 * Not a {@link StatusPillTone} because it is not a tone - it is what you use
 * when the row already spends its colour on a more important dimension
 * (see the "at most one coloured dimension per row" rule above), or when a value
 * genuinely carries no good/bad/informational signal.
 *
 * Exported because three plugins had each written these same three strings out
 * by hand. `StatusPill`'s `tone="neutral"` renders the `pill` half of it.
 */
export const neutralToneStyle = {
  pill: "text-muted-foreground",
  dot: "bg-muted-foreground",
  accent: "bg-border",
} as const;

/** The Porcelain status kind each pill tone maps onto (`info` is neutral). */
export const pillToneKind = {
  ok: "up",
  warn: "degraded",
  down: "down",
  unknown: "nodata",
  info: "neutral",
} as const satisfies Record<StatusPillTone, string>;
