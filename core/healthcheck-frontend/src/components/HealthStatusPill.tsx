import React from "react";
import { StatusPill } from "@checkstack/ui";
import type { HealthDisplayKind } from "./healthcheckDisplay.logic";

interface HealthStatusPillProps {
  status: HealthDisplayKind;
  label: string;
  className?: string;
}

/**
 * The health-check status pill: this package's `status` + `label` shape over the
 * shared pill in `@checkstack/ui`. Kept as a named component because it is used
 * across five healthcheck surfaces; only the chrome moved.
 */
export const HealthStatusPill: React.FC<HealthStatusPillProps> = ({
  status,
  label,
  className,
}) => (
  <StatusPill status={status} className={className}>
    {label}
  </StatusPill>
);
