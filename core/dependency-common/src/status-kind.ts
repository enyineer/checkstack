/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { DerivedState } from "./schemas";

const DEPENDENCY_STATE_KIND: Readonly<Record<DerivedState, StatusOrNeutral>> = {
  down: "down",
  degraded: "degraded",
  info: "neutral",
};

/**
 * A dependency's derived state: upstream down / degraded, or neutral info.
 */
export function dependencyStateToKind({ state }: { state: DerivedState }): StatusOrNeutral {
  return DEPENDENCY_STATE_KIND[state];
}
