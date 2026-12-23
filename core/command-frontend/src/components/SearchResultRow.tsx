import React from "react";
import { cn, DynamicIcon, Kbd, ListboxOption } from "@checkstack/ui";
import { type LucideIconName } from "@checkstack/common";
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
 * a contained row with the selection tint rather than a full-bleed wash. The
 * input keeps focus (the dialog drives the highlight), so the row is a
 * `ListboxOption` with managed focus.
 */
export const SearchResultRow: React.FC<SearchResultRowProps> = ({
  result,
  isSelected,
  onSelect,
  onHover,
  formatShortcut,
}) => {
  const shortcut =
    result.type === "command" && result.shortcuts && result.shortcuts.length > 0
      ? result.shortcuts[0]
      : undefined;
  return (
    <ListboxOption
      managedFocus
      active={isSelected}
      onSelect={onSelect}
      onHover={onHover}
      description={result.subtitle}
      icon={
        // Framed icon tile.
        <span
          className={cn(
            "grid size-9 place-items-center rounded-lg border bg-surface-inset transition-colors",
            isSelected ? "border-border-strong" : "border-border",
          )}
        >
          <DynamicIcon
            name={result.iconName as LucideIconName}
            className="size-4 text-muted-foreground"
          />
        </span>
      }
      trailing={
        <span className="flex items-center gap-2">
          {shortcut && <Kbd>{formatShortcut(shortcut)}</Kbd>}
          {isSelected && <CornerDownLeft aria-hidden className="size-4 text-foreground" />}
        </span>
      }
      // mx-2 insets the pill; width is clamped so it never overflows the list.
      className={cn(
        "mx-2 w-[calc(100%-1rem)] gap-3 rounded-lg px-3 py-2.5 font-medium",
        isSelected ? "bg-selection" : "text-muted-foreground hover:bg-surface-inset",
      )}
    >
      {result.title}
    </ListboxOption>
  );
};
