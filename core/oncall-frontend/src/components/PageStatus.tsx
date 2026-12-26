import React from "react";
import type { PageStatus as Status } from "@checkstack/oncall-common";
import { StatusBadge, type PageHeaderStatus } from "@checkstack/ui";
import { statusPresentation } from "../pages.logic";

/** Glyph and word of an on-call alert's status (never color alone). */
export const PageStatusBadge: React.FC<{ status: Status }> = ({ status }) => {
  const { label, glyph } = statusPresentation({ status });
  return <StatusBadge status={glyph} label={label} size="sm" />;
};

/** The status of an on-call alert for its own page header. */
export function pageStatus({ status }: { status: Status }): PageHeaderStatus {
  const { label, glyph } = statusPresentation({ status });
  return { kind: glyph, label };
}
