import * as React from "react";
import { STATUS_WORD, type StatusKind } from "@checkstack/common";
import { cn, focusRing, linkClass, touchTarget } from "../../utils";
import { StatusGlyph } from "./StatusGlyph";

export interface SystemChipProps {
  /** System name (an identifier, so it renders in mono). */
  name: string;
  status?: StatusKind;
  /** Environment tag shown muted after the name (e.g. "prod"). */
  environment?: string;
  /** Makes the chip a link. */
  href?: string;
  /**
   * Client-side navigation. When given with `href`, a plain click calls it
   * instead of a full page load (modifier clicks still open normally).
   */
  onNavigate?: (to: string) => void;
  size?: "sm" | "md";
  className?: string;
}

/** Glyph + mono system name + muted environment tag. */
export const SystemChip: React.FC<SystemChipProps> = ({
  name,
  status,
  environment,
  href,
  onNavigate,
  size = "md",
  className,
}) => {
  const content = (
    <>
      {status && (
        <StatusGlyph
          status={status}
          size={size === "sm" ? 8 : 10}
          label={`${name}: ${STATUS_WORD[status]}`}
        />
      )}
      <span className="truncate font-mono">{name}</span>
      {environment && (
        <span className="font-sans text-xs text-muted-foreground">
          {environment}
        </span>
      )}
    </>
  );
  const classes = cn(
    "inline-flex min-w-0 max-w-full items-center gap-1.5 text-foreground",
    size === "sm" ? "text-xs" : "text-sm",
    className,
  );
  if (!href) return <span className={classes}>{content}</span>;
  return (
    <a
      href={href}
      onClick={(event) => {
        if (
          !onNavigate ||
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        event.preventDefault();
        onNavigate(href);
      }}
      className={cn(
        classes,
        focusRing,
        touchTarget,
        linkClass,
        "rounded-sm",
      )}
    >
      {content}
    </a>
  );
};
