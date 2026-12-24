import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { useNavigate } from "react-router";
import {
  ExtensionSlot,
  PaletteResultsSlot,
  emitFindabilityEvent,
  markNavigationSource,
  useText,
  type PaletteSlotResult,
} from "@checkstack/frontend-api";
import {
  QueryErrorState,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  Kbd,
  cn,
  usePerformance,
} from "@checkstack/ui";
import { useDebouncedSearch, useFormatShortcut } from "../index";
import type { SearchResult } from "@checkstack/command-common";
import { Search, ArrowUp, ArrowDown, CornerDownLeft } from "lucide-react";
import { SearchResultRow } from "./SearchResultRow";
import { usePageResults } from "../usePageIndex";
import { PaletteEmptyState } from "./PaletteEmptyState";
import { mergePaletteResults } from "../palette-results.logic";

interface SearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const SearchDialog: React.FC<SearchDialogProps> = ({
  open,
  onOpenChange,
}) => {
  const navigate = useNavigate();
  const formatShortcut = useFormatShortcut();
  const { isLowPower } = usePerformance();
  const {
    results: backendResults,
    loading,
    failure: searchFailure,
    retry: retrySearch,
    setQuery: setSearchQuery,
    reset,
  } = useDebouncedSearch(300);

  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);

  // Findability telemetry (admin opt-in; emitting is a no-op while it is
  // off): remember the latest query and result count, and report a close
  // without a choice as an abandoned search.
  const lastSearchRef = useRef({ query: "", resultCount: 0, chosen: false });
  const wasOpenRef = useRef(open);
  useEffect(() => {
    if (wasOpenRef.current && !open) {
      const { query: lastQuery, resultCount, chosen } = lastSearchRef.current;
      if (!chosen && lastQuery.trim() !== "") {
        emitFindabilityEvent({
          type: "search.abandoned",
          query: lastQuery,
          resultCount,
        });
      }
    }
    if (open && !wasOpenRef.current) {
      lastSearchRef.current = { query: "", resultCount: 0, chosen: false };
    }
    wasOpenRef.current = open;
  }, [open]);

  // Trigger search when dialog opens or query changes
  useEffect(() => {
    if (open) {
      setSearchQuery(query);
      // Focus input after dialog opens
      setTimeout(() => inputRef.current?.focus(), 50);
    } else {
      // Reset state when dialog closes
      setQuery("");
      setSelectedIndex(0);
      reset();
    }
  }, [open, query, setSearchQuery, reset]);

  // Pages (the IA page index, filtered client-side by the user's access)
  // come first, then entities and commands from the backend search.
  const pageResults = usePageResults({ query });
  // Client-side sources (the navigation plugin's Recent rows). They come
  // first while the query is empty, after the pages once the user types.
  const [slotBySource, setSlotBySource] = useState<
    Record<string, PaletteSlotResult[]>
  >({});
  const onSlotResults = useCallback(
    ({
      sourceId,
      results: sourceResults,
    }: {
      sourceId: string;
      results: PaletteSlotResult[];
    }) => setSlotBySource((prev) => ({ ...prev, [sourceId]: sourceResults })),
    [],
  );
  const slotContext = useMemo(
    () => ({ query, onResults: onSlotResults }),
    [query, onSlotResults],
  );
  const t = useText();
  // Slot rows carry `Text` labels (a plugin may pass a message ref); the
  // palette merges them with the backend rows as plain strings.
  const slotResults = useMemo(
    () =>
      Object.values(slotBySource)
        .flat()
        .map(
          (row): SearchResult => ({
            ...row,
            title: t(row.title),
            subtitle: row.subtitle === undefined ? undefined : t(row.subtitle),
            category: t(row.category),
          }),
        ),
    [slotBySource, t],
  );
  const results = useMemo(
    () =>
      mergePaletteResults<SearchResult>({
        query,
        slot: slotResults,
        pages: pageResults,
        backend: backendResults,
      }),
    [query, slotResults, pageResults, backendResults],
  );

  // Group results by category
  const groupedResults: Record<string, SearchResult[]> = {};
  for (const result of results) {
    const category = result.category;
    if (!groupedResults[category]) {
      groupedResults[category] = [];
    }
    groupedResults[category].push(result);
  }

  // Flatten for navigation
  const flatResults = Object.values(groupedResults).flat();
  const resultCount = flatResults.length;
  useEffect(() => {
    if (open && !lastSearchRef.current.chosen) {
      lastSearchRef.current.query = query;
      lastSearchRef.current.resultCount = resultCount;
    }
  }, [open, query, resultCount]);

  // Reset selection when results change
  useEffect(() => {
    setSelectedIndex(0);
  }, [results]);

  const handleSelect = useCallback(
    (result: SearchResult) => {
      lastSearchRef.current.chosen = true;
      emitFindabilityEvent({
        type: "search.selected",
        query: lastSearchRef.current.query,
        resultCount: lastSearchRef.current.resultCount,
      });
      onOpenChange(false);
      if (result.route) {
        // Tagged for opt-in usage reporting (nav source).
        markNavigationSource({ source: "commandPalette" });
        navigate(result.route);
      }
    },
    [navigate, onOpenChange]
  );

  // Keyboard navigation
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      switch (e.key) {
        case "ArrowDown": {
          e.preventDefault();
          setSelectedIndex((prev) =>
            Math.min(prev + 1, flatResults.length - 1)
          );
          break;
        }
        case "ArrowUp": {
          e.preventDefault();
          setSelectedIndex((prev) => Math.max(prev - 1, 0));
          break;
        }
        case "Enter": {
          e.preventDefault();
          if (flatResults[selectedIndex]) {
            handleSelect(flatResults[selectedIndex]);
          }
          break;
        }
        case "Escape": {
          e.preventDefault();
          onOpenChange(false);
          break;
        }
      }
    },
    [flatResults, selectedIndex, handleSelect, onOpenChange]
  );

  // Render a single result item
  const renderResult = (result: SearchResult, globalIndex: number) => {
    const isSelected = globalIndex === selectedIndex;

    return (
      <SearchResultRow
        key={result.id}
        result={result}
        isSelected={isSelected}
        onSelect={() => handleSelect(result)}
        onHover={() => setSelectedIndex(globalIndex)}
        formatShortcut={formatShortcut}
      />
    );
  };

  // Track global index for selection
  let globalIndex = 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        flush
        // Porcelain: the palette is a floating layer, so it is the one place
        // that keeps the shared floating shadow; the surface itself is flat.
        className="overflow-hidden rounded-lg border border-border bg-popover shadow-float"
        hideCloseButton
        onKeyDown={handleKeyDown}
      >
        {/* Visually hidden but accessible title and description */}
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">
          Search commands and systems using the input below.
        </DialogDescription>
        {open && <ExtensionSlot slot={PaletteResultsSlot} context={slotContext} />}
        {/* Search input */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border/60 bg-surface/60">
          <Search className="w-5 h-5 text-muted-foreground/70 flex-shrink-0" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              setQuery(e.target.value)
            }
            // ui-kit-allow: search-words the palette's bare field cannot be a SearchInput (it brings its own frame, icon and role)
            placeholder="Search commands and systems..."
            appearance="bare"
            className="text-base placeholder:text-muted-foreground/60"
          />
        </div>

        {/* Results */}
        <div
          role={flatResults.length > 0 && !loading ? "listbox" : undefined}
          aria-label={flatResults.length > 0 && !loading ? "Search results" : undefined}
          className="max-h-[300px] overflow-y-auto py-2"
        >
          {loading ? (
            <PaletteEmptyState message="Searching..." isLowPower={isLowPower} />
          ) : flatResults.length === 0 && searchFailure ? (
            <QueryErrorState
              compact
              className="px-4 py-10 text-center"
              error={searchFailure}
              resource="the results"
              onRetry={retrySearch}
            />
          ) : flatResults.length === 0 ? (
            <PaletteEmptyState
              message={query ? "No results found" : "Start typing to search..."}
              isLowPower={isLowPower}
            />
          ) : (
            Object.entries(groupedResults).map(
              ([category, categoryResults], groupIndex) => (
                <div
                  key={category}
                  role="group"
                  aria-label={category}
                  className={cn(
                    groupIndex > 0 && "mt-1 border-t border-border/40",
                  )}
                >
                  {/* Category header */}
                  <div className="flex items-center gap-1.5 px-4 pt-3 pb-1.5 text-xs font-medium text-muted-foreground">
                    <span>{category}</span>
                    <span className="text-muted-foreground/50">
                      ({categoryResults.length})
                    </span>
                  </div>
                  {/* Category results */}
                  {categoryResults.map((result) => {
                    const element = renderResult(result, globalIndex);
                    globalIndex++;
                    return element;
                  })}
                </div>
              )
            )
          )}
        </div>

        {/* Footer with keyboard hints */}
        <div
          className={cn(
            // Keyboard hints mean nothing on a touch device.
            "flex items-center gap-4 px-4 py-2 border-t border-border text-xs text-muted-foreground bg-inset [@media(pointer:coarse)]:hidden",
          )}
        >
          <div className="flex items-center gap-1.5">
            <Kbd>
              <ArrowUp className="size-3" />
            </Kbd>
            <Kbd>
              <ArrowDown className="size-3" />
            </Kbd>
            <span>Navigate</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Kbd>
              <CornerDownLeft className="size-3" />
            </Kbd>
            <span>Select</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Kbd>esc</Kbd>
            <span>Close</span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
