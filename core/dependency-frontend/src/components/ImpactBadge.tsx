import React from "react";
import { StatusBadge } from "@checkstack/ui";
import {
  IMPACT_TYPE_LABELS,
  type ImpactType,
} from "@checkstack/dependency-common";
import { impactTypeStatusKind } from "./statusPill.logic";

/**
 * A dependency's impact as a Porcelain status badge (glyph + word): critical
 * reads down, degraded reads degraded, informational is neutral (word only).
 * The mapping lives in `statusPill.logic`; the words in `IMPACT_TYPE_LABELS`.
 */
export const ImpactBadge: React.FC<{ impactType: ImpactType }> = ({
  impactType,
}) => (
  <StatusBadge
    status={impactTypeStatusKind({ impactType })}
    label={IMPACT_TYPE_LABELS[impactType].label}
    size="sm"
    bordered
  />
);
