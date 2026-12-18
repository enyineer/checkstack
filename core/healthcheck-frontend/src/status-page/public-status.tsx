import React from "react";
import {
  CheckCircle2,
  AlertTriangle,
  AlertOctagon,
  Wrench,
  HelpCircle,
} from "lucide-react";
import { StatusGlyph, statusKindStyles } from "@checkstack/ui";
import {
  publicStatusToKind,
  type PublicStatus,
} from "@checkstack/status-page-common";

export interface StatusMeta {
  label: string;
  /** Solid color for dots / uptime bars. */
  solid: string;
  /** Soft pill background + text. */
  soft: string;
  /** Hero banner background + border. */
  hero: string;
  Icon: React.ComponentType<{ className?: string }>;
}

/**
 * Status visual tokens (color + icon) keyed by the public status enum, used by
 * the health widgets (system health, group status, uptime bars).
 */
export const STATUS: Record<PublicStatus, StatusMeta> = {
  operational: {
    label: "Operational",
    solid: "bg-status-ok",
    soft: "bg-status-ok/10 text-status-ok",
    hero: "bg-status-ok/10 text-status-ok ring-status-ok/20",
    Icon: CheckCircle2,
  },
  degraded: {
    label: "Degraded",
    solid: "bg-status-warn",
    soft: "bg-status-warn/10 text-status-warn",
    hero: "bg-status-warn/10 text-status-warn ring-status-warn/20",
    Icon: AlertTriangle,
  },
  partial_outage: {
    label: "Partial outage",
    solid: "bg-status-warn",
    soft: "bg-status-warn/10 text-status-warn",
    hero: "bg-status-warn/10 text-status-warn ring-status-warn/20",
    Icon: AlertTriangle,
  },
  major_outage: {
    label: "Major outage",
    solid: "bg-status-down",
    soft: "bg-status-down/10 text-status-down-text",
    hero: "bg-status-down/10 text-status-down-text ring-status-down/20",
    Icon: AlertOctagon,
  },
  maintenance: {
    label: "Maintenance",
    // Blue `info`, not grey: a system under planned maintenance is neither
    // broken nor in an unknown state - it is a deliberate, announced window.
    // Grey read as "we have no idea", which is the opposite of the message.
    solid: "bg-status-info",
    soft: "bg-status-info/10 text-status-info",
    hero: "bg-status-info/10 text-status-info ring-status-info/20",
    Icon: Wrench,
  },
  unknown: {
    label: "Unknown",
    solid: "bg-status-unknown",
    soft: "bg-status-unknown/10 text-status-unknown",
    hero: "bg-status-unknown/10 text-status-unknown ring-status-unknown/20",
    Icon: HelpCircle,
  },
};

/**
 * The PUBLIC overall-status pill (operational / degraded / outage). Distinct
 * from the shared `StatusPill`: it is keyed by the public status enum and draws
 * from that enum's own visual tokens, not from the internal status table.
 */
export const PublicStatusPill: React.FC<{ status: PublicStatus }> = ({ status }) => {
  const kind = publicStatusToKind({ status });
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium ${statusKindStyles[kind].text}`}
    >
      <StatusGlyph status={kind} size={10} />
      {STATUS[status].label}
    </span>
  );
};
