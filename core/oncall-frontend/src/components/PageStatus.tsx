import React from "react";
import type { PageStatus as Status } from "@checkstack/oncall-common";
import { StatusBadge } from "@checkstack/ui";
import { statusPresentation } from "../pages.logic";

/** Glyph and word of a page's status (never colour alone). */
export const PageStatusBadge: React.FC<{ status: Status }> = ({ status }) => {
  const { label, glyph } = statusPresentation({ status });
  return <StatusBadge status={glyph} label={label} size="sm" />;
};
