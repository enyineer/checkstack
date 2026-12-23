import React, { useRef, useState, useEffect } from "react";
import { cn } from "../utils";
import { formatTime } from "../formatting";
import type { Tone } from "./tone";
import { usePerformance } from "./PerformanceProvider";

export interface TerminalEntry {
  id: string;
  timestamp: Date;
  content: string;
  tone?: Tone;
  suffix?: string;
}

interface TerminalFeedProps {
  entries: TerminalEntry[];
  maxEntries?: number;
  /** Maximum height for the terminal content area (e.g., "300px", "50dvh") */
  maxHeight?: string;
  title?: string;
  /**
   * `window` (default): a bordered well with a `$ title` bar. `bare`: only the
   * monospace log on the inset background, for use as the body of a
   * `SectionCard` (the frame brings the border and the header).
   */
  variant?: "window" | "bare";
  className?: string;
}

const TONE_CONFIG: Record<Tone, { symbol: string; textClass: string }> = {
  success: {
    symbol: "✓",
    textClass: "text-status-up-text",
  },
  warning: {
    symbol: "!",
    textClass: "text-status-degraded-text",
  },
  danger: {
    symbol: "✗",
    textClass: "text-status-down-text",
  },
  info: {
    symbol: "●",
    textClass: "text-muted-foreground",
  },
  neutral: {
    symbol: "→",
    textClass: "text-muted-foreground",
  },
  muted: {
    symbol: "→",
    textClass: "text-muted-foreground",
  },
};

/**
 * TerminalFeed - Generic CLI-style activity log
 * A generic terminal display component that receives entries from the caller.
 * The component is agnostic to domain-specific logic (health checks, notifications, etc.)
 *
 * Entries are displayed with newest at the bottom (chronological order).
 * Auto-scrolls to bottom on new entries unless user is hovering the terminal.
 */
export const TerminalFeed: React.FC<TerminalFeedProps> = ({
  entries,
  maxEntries = 8,
  maxHeight,
  title = "terminal",
  variant = "window",
  className,
}) => {
  const bare = variant === "bare";
  const { isLowPower } = usePerformance();
  const contentRef = useRef<HTMLDivElement>(null);
  const [isHovering, setIsHovering] = useState(false);

  // Get entries to display, then reverse so newest is at bottom
  const displayEntries = entries.slice(0, maxEntries).toReversed();

  // Auto-scroll to bottom when entries change (unless user is hovering)
  useEffect(() => {
    if (!isHovering && contentRef.current) {
      contentRef.current.scrollTop = contentRef.current.scrollHeight;
    }
  }, [entries, isHovering]);

  return (
    <div
      className={cn(
        // Porcelain: a flat inset well that follows the light/dark theme, no
        // faux-window chrome or drop shadow.
        "overflow-hidden @container",
        !bare && "rounded-lg border border-border",
        "bg-surface-inset text-foreground",
        className
      )}
    >
      {/* Terminal header */}
      {!bare && (
        <div className="flex items-center gap-2 px-4 py-2 bg-surface border-b border-border">
          {/* Title */}
          <span className="min-w-0 truncate text-xs text-muted-foreground font-mono" title={title}>
            $ {title}
          </span>
        </div>
      )}

      {/* Terminal content */}
      <div
        ref={contentRef}
        className="p-3 font-mono text-xs space-y-1 min-h-[200px] overflow-y-auto @md:p-4 @md:text-sm"
        style={maxHeight ? { maxHeight } : undefined}
        onMouseEnter={() => setIsHovering(true)}
        onMouseLeave={() => setIsHovering(false)}
      >
        {displayEntries.length === 0 ? (
          <div className={cn("text-muted-foreground", !isLowPower && "animate-pulse")}>
            Waiting for events...
          </div>
        ) : (
          displayEntries.map((entry) => {
            const config = TONE_CONFIG[entry.tone ?? "neutral"];
            return (
              <div
                key={entry.id}
                className="flex flex-wrap items-start gap-x-2 group"
              >
                {/* Timestamp */}
                <span className="text-muted-foreground flex-shrink-0">
                  [{formatTime(entry.timestamp)}]
                </span>
                {/* Status symbol */}
                <span className={cn("flex-shrink-0", config.textClass)}>
                  {config.symbol}
                </span>
                {/* Content - allows wrapping */}
                <span className="text-foreground break-words">
                  {entry.content}
                </span>
                {/* Optional suffix (e.g., response time) */}
                {entry.suffix && (
                  <span className="text-muted-foreground text-xs flex-shrink-0 ml-auto">
                    {entry.suffix}
                  </span>
                )}
              </div>
            );
          })
        )}

        {/* Blinking cursor - animation disabled in low power mode */}
        <div className="flex items-center gap-1 mt-2">
          <span className="text-muted-foreground">$</span>
          <span className={cn(
            "w-2 h-4 bg-foreground",
            !isLowPower && "animate-pulse"
          )} />
        </div>
      </div>
    </div>
  );
};
