import { z } from "zod";

/**
 * The platform-wide presentational status vocabulary (Porcelain).
 *
 * Every domain status (a health-check run, an SLO tier, a public status-page
 * state, an automation run, ...) maps onto ONE of these kinds through a pure
 * mapper that lives next to the domain schema in its `*-common` package. The
 * UI renders a kind as a glyph plus a word (`StatusGlyph` / `StatusBadge` in
 * `@checkstack/ui`); the backend (the AI `system.issues` tool, triage) emits
 * the same kinds, so UI and AI agree.
 *
 * | kind        | glyph                | word        |
 * |-------------|----------------------|-------------|
 * | up          | filled square        | Up          |
 * | degraded    | half-filled square   | Degraded    |
 * | down        | diamond              | Down        |
 * | maintenance | hatched square       | Maintenance |
 * | nodata      | dashed outline       | No data     |
 * | paused      | two bars             | Paused      |
 *
 * A value that carries no status at all (a lifecycle word such as an
 * incident's "investigating") maps to {@link NEUTRAL_STATUS}: it is shown as
 * a word only, with no glyph and no colour.
 */
export const statusKindSchema = z.enum([
  "up",
  "degraded",
  "down",
  "maintenance",
  "nodata",
  "paused",
]);
export type StatusKind = z.infer<typeof statusKindSchema>;

/** Marker for "no status": a word with no glyph and no colour. */
export const NEUTRAL_STATUS = "neutral" as const;
export type NeutralStatus = typeof NEUTRAL_STATUS;

/** A mapper's result: a status kind, or neutral (no glyph). */
export type StatusOrNeutral = StatusKind | NeutralStatus;

export const statusOrNeutralSchema = z.union([
  statusKindSchema,
  z.literal(NEUTRAL_STATUS),
]);

/**
 * Severity rank used to pick the worst status (PLAN.md M15):
 * down > degraded > nodata > maintenance > paused > up.
 *
 * `nodata` outranks `maintenance` on purpose: a system that stopped reporting
 * is a problem to look at, a planned maintenance is not.
 */
export const STATUS_RANK: Readonly<Record<StatusKind, number>> = {
  down: 5,
  degraded: 4,
  nodata: 3,
  maintenance: 2,
  paused: 1,
  up: 0,
};

/** The default word shown next to each glyph. */
export const STATUS_WORD: Readonly<Record<StatusKind, string>> = {
  up: "Up",
  degraded: "Degraded",
  down: "Down",
  maintenance: "Maintenance",
  nodata: "No data",
  paused: "Paused",
};

export function isStatusKind(value: unknown): value is StatusKind {
  return statusKindSchema.safeParse(value).success;
}

/**
 * The worst of a set of statuses by {@link STATUS_RANK}, ignoring neutral
 * values. `undefined` when there is nothing to rank.
 */
export function worstStatus({
  statuses,
}: {
  statuses: Iterable<StatusOrNeutral | undefined | null>;
}): StatusKind | undefined {
  let worst: StatusKind | undefined;
  for (const status of statuses) {
    if (!status || status === NEUTRAL_STATUS) continue;
    if (worst === undefined || STATUS_RANK[status] > STATUS_RANK[worst]) {
      worst = status;
    }
  }
  return worst;
}

/**
 * Comparator that sorts the worst status first (for triage lists). Ties keep
 * their input order when used with a stable sort.
 */
export function compareStatusWorstFirst({
  a,
  b,
}: {
  a: StatusKind;
  b: StatusKind;
}): number {
  return STATUS_RANK[b] - STATUS_RANK[a];
}

/**
 * Whether a status is a problem someone should look at (drives counts such as
 * "1/4" problem pills and the live favicon). Up, paused and maintenance are
 * not problems; no data is.
 */
export function isProblemStatus(status: StatusOrNeutral | undefined): boolean {
  return status === "down" || status === "degraded" || status === "nodata";
}

/** Drop neutral: a status kind, or `undefined` for a no-glyph value. */
export function statusKindOrUndefined(
  status: StatusOrNeutral | undefined,
): StatusKind | undefined {
  return status === NEUTRAL_STATUS ? undefined : status;
}
