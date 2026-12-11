/**
 * Pure, DOM-free helpers for mapping dependency status / impact values onto the
 * Porcelain status model (`StatusKind`, rendered by `StatusBadge` /
 * `StatusGlyph`). Informational values are not a status, so they read
 * `neutral` (word only, no glyph). These return plain values, never DOM, so
 * they stay trivially unit-testable.
 */

import type { StatusOrNeutral } from "@checkstack/common";
import type { ImpactType } from "@checkstack/dependency-common";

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
