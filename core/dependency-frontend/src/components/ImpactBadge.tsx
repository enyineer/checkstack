import React from "react";
import { Badge } from "@checkstack/ui";
import {
  IMPACT_TYPE_LABELS,
  type ImpactType,
} from "@checkstack/dependency-common";

/**
 * A dependency's impact as a neutral outline tag ("Impact: Critical").
 * Impact says how much a dependency matters to this system, not how healthy
 * the other system is, so it never uses a health glyph or status color: a
 * healthy upstream with critical impact must not read as "Critical" or
 * "Degraded" the way a status does.
 */
export const ImpactBadge: React.FC<{ impactType: ImpactType }> = ({
  impactType,
}) => (
  <Badge
    variant="outline"
    className="text-xs"
    title={IMPACT_TYPE_LABELS[impactType].description}
  >
    Impact: {IMPACT_TYPE_LABELS[impactType].label}
  </Badge>
);
