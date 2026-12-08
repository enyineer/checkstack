/**
 * Pure, DOM-free helpers for mapping dependency status / impact values onto the
 * Porcelain status model (`StatusKind`, rendered by `StatusBadge` /
 * `StatusGlyph`). Informational values are not a status, so they read
 * `neutral` (word only, no glyph). These return plain values, never DOM, so
 * they stay trivially unit-testable.
 */

import type { StatusOrNeutral } from "@checkstack/common";
import type { DerivedState, ImpactType } from "@checkstack/dependency-common";

/**
 * Map a free-form upstream `ownStatus` string onto a status kind. Anything that
 * reads as healthy/operational/ok/up is `up`; degraded/warn-like is
 * `degraded`; down/critical/error/unhealthy is `down`; everything else is
 * `neutral`.
 */
export function ownStatusKind({ ownStatus }: { ownStatus: string }): StatusOrNeutral {
  const value = ownStatus.toLowerCase();
  if (
    value === "down" ||
    value === "critical" ||
    value === "error" ||
    value === "unhealthy"
  ) {
    return "down";
  }
  if (value === "degraded" || value === "warn" || value === "warning") {
    return "degraded";
  }
  if (
    value === "operational" ||
    value === "ok" ||
    value === "healthy" ||
    value === "up"
  ) {
    return "up";
  }
  return "neutral";
}

/** Status kind of a derived dependency state (info is neutral). */
export function derivedStateStatusKind({
  state,
}: {
  state: DerivedState;
}): StatusOrNeutral {
  switch (state) {
    case "down": {
      return "down";
    }
    case "degraded": {
      return "degraded";
    }
    default: {
      return "neutral";
    }
  }
}

/** Status kind of a dependency impact type (informational is neutral). */
export function impactTypeStatusKind({
  impactType,
}: {
  impactType: ImpactType;
}): StatusOrNeutral {
  switch (impactType) {
    case "critical": {
      return "down";
    }
    case "degraded": {
      return "degraded";
    }
    default: {
      return "neutral";
    }
  }
}
