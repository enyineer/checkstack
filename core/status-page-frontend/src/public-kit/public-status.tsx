import React from "react";
import { StatusGlyph, statusKindStyles, type StatusGlyphSize } from "@checkstack/ui";
import {
  publicStatusToKind,
  type PublicStatus,
} from "@checkstack/status-page-common";

/**
 * How a public status looks and reads: ONE table for the overall banner, the
 * rows and the uptime bars, so the same status never looks different in two
 * places of a page. Every status has its own sign, because color alone does not
 * reach everyone.
 */
export const PUBLIC_STATUS_WORD: Readonly<Record<PublicStatus, string>> = {
  operational: "Operational",
  degraded: "Degraded performance",
  partial_outage: "Partial outage",
  major_outage: "Major outage",
  maintenance: "Maintenance",
  unknown: "No data",
};

/** Text and fill classes of a public status. */
export function publicStatusStyle({ status }: { status: PublicStatus }) {
  return statusKindStyles[publicStatusToKind({ status })];
}

/** The partial-outage sign: the diamond of a major outage, half full. */
const PartialOutageGlyph: React.FC<{ size: StatusGlyphSize }> = ({ size }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 12 12"
    data-status="partial_outage"
    // ui-kit-allow: status-fill-as-text the color of a drawn sign (currentColor), not of text
    className="inline-block shrink-0 text-status-down"
    aria-hidden
  >
    <polygon
      points="6,1.4 10.6,6 6,10.6 1.4,6"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
    />
    <polygon points="0.5,6 11.5,6 6,11.5" fill="currentColor" />
  </svg>
);

/** The sign of a public status. Decorative: always put the word next to it. */
export const PublicStatusGlyph: React.FC<{
  status: PublicStatus;
  size?: StatusGlyphSize;
}> = ({ status, size = 10 }) =>
  status === "partial_outage" ? (
    <PartialOutageGlyph size={size} />
  ) : (
    <StatusGlyph status={publicStatusToKind({ status })} size={size} />
  );

/** Sign and word of one system's or group's status. */
export const PublicStatusPill: React.FC<{ status: PublicStatus }> = ({ status }) => (
  <span
    className={`inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-medium ${publicStatusStyle({ status }).text}`}
  >
    <PublicStatusGlyph status={status} />
    {PUBLIC_STATUS_WORD[status]}
  </span>
);
