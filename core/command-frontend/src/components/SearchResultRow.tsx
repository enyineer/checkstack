import React from "react";
import { cn, DynamicIcon, Kbd, type LucideIconName } from "@checkstack/ui";
import type { SearchResult } from "@checkstack/command-common";
import { CornerDownLeft } from "lucide-react";

interface SearchResultRowProps {
  result: SearchResult;
  isSelected: boolean;
  onSelect: () => void;
  onHover: () => void;
  formatShortcut: (shortcut: string) => string;
}

/**
 * A single command-palette result row.
 *
 * Leads with a framed icon tile for a consistent visual anchor, promotes the
 * title to the primary line and demotes the subtitle, and renders selection as
 * a contained row with the selection tint rather than a full-bleed wash.
 */
export const SearchResultRow: React.FC<SearchResultRowProps> = ({
  result,
  isSelected,
  onSelect,
  onHover,
  formatShortcut,
}) => {
  return (
    // ui-kit-allow: raw-button palette result row (icon tile, subtitle, shortcut chips, enter hint): ListboxOption has no trailing slot
    <button
      onClick={onSelect}
      onMouseEnter={onHover}
      className={cn(
        // mx-2 insets the pill; width is clamped so it never overflows the list
        "group relative flex items-center gap-3 mx-2 w-[calc(100%-1rem)] px-3 py-2.5 rounded-lg text-left transition-all",
        isSelected
          ? "bg-selection text-foreground"
          : "text-muted-foreground hover:bg-surface-inset",
      )}
    >
      {/* Framed icon tile */}
      <span
        className={cn(
          "grid place-items-center size-9 flex-shrink-0 rounded-lg border bg-surface-inset transition-colors",
          isSelected ? "border-border-strong" : "border-border",
        )}
      >
        <DynamicIcon
          name={result.iconName as LucideIconName}
          className="size-4 text-muted-foreground"
        />
      </span>

      <div className="flex-1 min-w-0">
        <span className="block truncate text-sm font-medium text-foreground">
          {result.title}
        </span>
        {result.subtitle && (
          <span className="block truncate text-xs text-muted-foreground mt-0.5">
            {result.subtitle}
          </span>
        )}
      </div>

      {/* Shortcut chip for commands */}
      {result.type === "command" &&
        result.shortcuts &&
        result.shortcuts.length > 0 && (
          <div className="flex gap-1 flex-shrink-0">
            {result.shortcuts.slice(0, 1).map((shortcut) => (
              <Kbd key={shortcut}>{formatShortcut(shortcut)}</Kbd>
            ))}
          </div>
        )}

      {isSelected && (
        <CornerDownLeft className="size-4 flex-shrink-0 text-foreground" />
      )}
    </button>
  );
};
