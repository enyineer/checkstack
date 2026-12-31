import * as React from "react";
import type { StatusKind } from "@checkstack/common";
import { cn } from "../utils";
import {
  APP_MARK_CHECK_POINTS,
  APP_MARK_CHECK_STROKE,
  APP_MARK_VIEWBOX,
  appMarkShowsStatus,
} from "./AppMark.logic";
import { GLYPH_VIEWBOX } from "./status/StatusGlyph.logic";
import { StatusGlyph } from "./status/StatusGlyph";

export interface AppMarkProps {
  /** Rendered size in px. Defaults to 24. */
  size?: number;
  /**
   * With `degraded`, `down` or `maintenance` the mark carries that status's
   * glyph in its corner. Other statuses show the plain mark.
   */
  status?: StatusKind;
  /** Accessible name. Without it the mark is decorative. */
  title?: string;
  className?: string;
}

/**
 * The Checkstack mark: an ink square with a check notched out of it. Flat, no
 * gradient, no filter. Follows the theme (ink flips in dark mode).
 */
export const AppMark: React.FC<AppMarkProps> = ({
  size = 24,
  status,
  title,
  className,
}) => {
  const a11y = title
    ? { role: "img" as const, "aria-label": title }
    : { "aria-hidden": true as const };
  const showStatus = appMarkShowsStatus(status);
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${APP_MARK_VIEWBOX} ${APP_MARK_VIEWBOX}`}
      data-status={showStatus ? status : undefined}
      className={cn("inline-block shrink-0", className)}
      {...a11y}
    >
      {title ? <title>{title}</title> : undefined}
      <rect
        x={0}
        y={0}
        width={APP_MARK_VIEWBOX}
        height={APP_MARK_VIEWBOX}
        fill="hsl(var(--ink))"
      />
      <polyline
        points={APP_MARK_CHECK_POINTS}
        fill="none"
        stroke="hsl(var(--ink-contrast))"
        strokeWidth={APP_MARK_CHECK_STROKE}
        strokeLinecap="square"
      />
      {showStatus && (
        <>
          <rect x={11} y={11} width={13} height={13} fill="hsl(var(--surface))" />
          <svg
            x={12}
            y={12}
            width={12}
            height={12}
            viewBox={`0 0 ${GLYPH_VIEWBOX} ${GLYPH_VIEWBOX}`}
          >
            <StatusGlyph status={status} size={12} />
          </svg>
        </>
      )}
    </svg>
  );
};
