import React from "react";
import { StatusBadge } from "@checkstack/ui";
import type { ImpactType } from "@checkstack/dependency-common";
import { impactTypeStatusKind } from "./statusPill.logic";

/** Human label per impact type. */
const IMPACT_LABELS: Record<ImpactType, string> = {
  critical: "Critical",
  degraded: "Degraded",
  informational: "Info",
};

/**
 * A dependency's impact as a Porcelain status badge (glyph + word): critical
 * reads down, degraded reads degraded, informational is neutral (word only).
 * The mapping lives in `statusPill.logic`.
 */
export const ImpactBadge: React.FC<{ impactType: ImpactType }> = ({
  impactType,
}) => (
  <StatusBadge
    status={impactTypeStatusKind({ impactType })}
    label={IMPACT_LABELS[impactType]}
    size="sm"
    bordered
  />
);
