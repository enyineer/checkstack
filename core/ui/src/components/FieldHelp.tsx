import * as React from "react";
import { ExternalLink, Info } from "lucide-react";
import { cn, focusRing, touchHitArea, touchTarget, linkClass } from "../utils";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import { usePerformance } from "./PerformanceProvider";
import {
  resolveDocsUrl,
  type FieldHelpContent,
} from "./FieldHelp.logic";

export type { FieldHelpContent } from "./FieldHelp.logic";

export interface FieldHelpProps {
  /** The help to show. Render nothing when undefined. */
  help: FieldHelpContent | undefined;
  /**
   * Name of the field the help is about. Used in the button's accessible name
   * ("Help: Run as") so screen reader users know what it explains.
   */
  subject: string;
  /**
   * `icon` (default): the small "i", for dense rows (rules, steps). `text`: a
   * "Learn more" link, which ends the help sentence of a form field.
   */
  appearance?: "icon" | "text";
  className?: string;
}

/**
 * A small "i" button next to a field label that opens a short popover: what
 * the field does, how it works, an example and (when relevant) a docs link.
 *
 * It is a TOGGLETIP, not a tooltip: it opens on click / Enter / Space, holds a
 * link, and closes on Escape or an outside click while focus returns to the
 * button. Keep essential instructions visible on the page itself; this is for
 * optional explanation.
 *
 * Under low-power mode the popover skips its open/close animation (handled by
 * `PopoverContent`) and the icon never animates.
 */
export const FieldHelp: React.FC<FieldHelpProps> = ({
  help,
  subject,
  appearance = "icon",
  className,
}) => {
  const { isLowPower } = usePerformance();
  if (!help) return <></>;
  const docsUrl = resolveDocsUrl({ docsPath: help.docsPath });
  return (
    <Popover>
      <PopoverTrigger asChild>
        {appearance === "text" ? (
          <button
            type="button"
            aria-label={`Learn more: ${subject}`}
            className={cn(focusRing, linkClass, touchHitArea, "rounded", className)}
          >
            Learn more
          </button>
        ) : (
          <button
            type="button"
            aria-label={`Help: ${subject}`}
            className={cn(
              focusRing,
              "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground",
              touchTarget,
              !isLowPower && "transition-colors",
              className,
            )}
          >
            <Info className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-72 max-w-[calc(100vw-2rem)] space-y-2 bg-popover p-3 text-xs"
      >
        <p className="font-medium text-foreground">{help.summary}</p>
        {help.details && (
          <p className="leading-relaxed text-muted-foreground">{help.details}</p>
        )}
        {help.example && (
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              Example
            </p>
            <code className="block whitespace-pre-wrap break-words rounded border border-border bg-surface-inset px-2 py-1 font-mono text-xs text-foreground">
              {help.example}
            </code>
          </div>
        )}
        {docsUrl && (
          <a
            href={docsUrl}
            target="_blank"
            rel="noreferrer"
            className={cn(linkClass, "inline-flex items-center gap-1")}
          >
            Learn more
            <ExternalLink className="h-3 w-3" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        )}
      </PopoverContent>
    </Popover>
  );
};
