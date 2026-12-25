import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn, linkClass } from "../../utils";
import { VirtualList } from "../VirtualList";
import { usePerformance } from "../PerformanceProvider";
import {
  allContainerPaths,
  ancestorPaths,
  defaultExpanded,
  flattenVisible,
  ROOT_PATH,
  type TreeRow,
} from "./tree.logic";
import { isTypeaheadKey, resolveTreeKey } from "./keyboard.logic";
import {
  pickLabel,
  ruleDomId,
  suggestOperator,
  type ResultHighlight,
} from "./highlights.logic";
import { displayNumber, truncateInline } from "./format.logic";
import type { ResultPick } from "./types";
import { PickableValue } from "./PickPopover";

export interface ResultTreeHandle {
  expandAll: () => void;
  collapseAll: () => void;
  /** Path of the focused row. */
  focusedPath: () => string | undefined;
  /** Value of the focused row. */
  focusedValue: () => unknown;
  /** Reveal and focus a path. Returns false when the path is not in the tree. */
  focusPath: (path: string) => boolean;
}

/** What a value section knows about one of its fields. */
export interface DescribedPath {
  label?: string;
  unit?: string;
  /** Names of the field's values: `transport` -> "Could not connect". */
  enumLabels?: Readonly<Record<string, string>>;
}

export interface ResultTreeProps {
  value: unknown;
  sectionId: string;
  ariaLabel: string;
  viewerId: string;
  mode: "inspect" | "pick";
  onPick?: (pick: ResultPick) => void;
  /** Highlights for this section, keyed by path. */
  highlights?: ReadonlyMap<string, ResultHighlight>;
  /** Paths matched by the JSONPath filter (marked + revealed). */
  filterPaths?: ReadonlyArray<string>;
  /** Text needle for search marking. */
  needle?: string;
  /** Labels, units and value names of assertable fields (top-level keys of a value section). */
  describePath?: (path: string) => DescribedPath | undefined;
  className?: string;
}

const TYPE_CLASS: Record<TreeRow["type"], string> = {
  string: "text-status-up-text",
  number: "text-foreground",
  boolean: "text-status-degraded-text",
  null: "text-muted-foreground italic",
  object: "text-muted-foreground",
  array: "text-muted-foreground",
};

function scalarText(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (value === undefined) return "undefined";
  if (typeof value === "number") return displayNumber(value);
  return JSON.stringify(value) ?? String(value);
}

function LongString({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const cut = truncateInline({ text });
  if (!cut.truncated || all) return <>{JSON.stringify(text)}</>;
  return (
    <>
      {JSON.stringify(cut.text).slice(0, -1)}…&quot;{" "}
      <button
        type="button"
        tabIndex={-1}
        className={linkClass}
        onClick={(event) => {
          event.stopPropagation();
          setAll(true);
        }}
      >
        show all ({cut.hiddenChars.toLocaleString()} more characters)
      </button>
    </>
  );
}

/**
 * Accessible, virtualized JSON tree (APG tree view): one tab stop, roving
 * focus, true aria-level / aria-setsize / aria-posinset under virtualization.
 */
export const ResultTree = forwardRef<ResultTreeHandle, ResultTreeProps>(function ResultTree(
  {
    value,
    sectionId,
    ariaLabel,
    viewerId,
    mode,
    onPick,
    highlights,
    filterPaths,
    needle,
    describePath,
    className,
  },
  ref,
) {
  const { isLowPower } = usePerformance();
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const initial = defaultExpanded({ value });
    for (const path of highlights?.keys() ?? []) {
      for (const ancestor of ancestorPaths(path)) initial.add(ancestor);
    }
    return initial;
  });
  const [focusIndex, setFocusIndex] = useState(0);
  /** Path of the value whose "add rule" popover is open. */
  const [pickOpenPath, setPickOpenPath] = useState<string | undefined>();
  const [scrollTo, setScrollTo] = useState<number | undefined>();
  const typeahead = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const rowRefs = useRef(new Map<number, HTMLDivElement>());
  const hasFocus = useRef(false);

  // Reveal filter matches.
  useEffect(() => {
    if (!filterPaths || filterPaths.length === 0) return;
    setExpanded((previous) => {
      const next = new Set(previous);
      for (const path of filterPaths.slice(0, 200)) {
        for (const ancestor of ancestorPaths(path)) next.add(ancestor);
      }
      return next;
    });
  }, [filterPaths]);

  const rows = useMemo(() => flattenVisible({ value, expanded }), [value, expanded]);
  const filterSet = useMemo(() => new Set(filterPaths), [filterPaths]);
  const safeFocus = Math.min(focusIndex, Math.max(0, rows.length - 1));

  const focusRow = useCallback((index: number) => {
    setFocusIndex(index);
    setScrollTo(index);
  }, []);

  // Move DOM focus to the active row once it is mounted (after scroll). Never
  // while a value's "add rule" popover is open: pulling focus back to a row
  // is a focus-outside for the popover and closed it on the first click, so a
  // value pick needed a second click (UX re-check N8).
  useEffect(() => {
    if (!hasFocus.current || pickOpenPath !== undefined) return;
    const element = rowRefs.current.get(safeFocus);
    if (element && document.activeElement !== element) element.focus();
  });

  const pickOf = useCallback(
    (row: TreeRow): ResultPick => {
      const described = describePath?.(row.path);
      return {
        sectionId,
        path: row.path,
        value: row.value,
        suggestedOperator: suggestOperator(row.value, described?.unit),
        ...(described?.label ? { label: described.label } : {}),
        ...(described?.unit ? { unit: described.unit } : {}),
      };
    },
    [sectionId, describePath],
  );

  const pick = useCallback(
    (row: TreeRow) => {
      if (mode !== "pick" || !onPick) return;
      onPick(pickOf(row));
    },
    [mode, onPick, pickOf],
  );

  const toggle = useCallback((path: string, open?: boolean) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      const shouldOpen = open ?? !next.has(path);
      if (shouldOpen) next.add(path);
      else next.delete(path);
      return next;
    });
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      expandAll: () => setExpanded(allContainerPaths({ value })),
      collapseAll: () => {
        setExpanded(new Set([ROOT_PATH]));
        focusRow(0);
      },
      focusedPath: () => rows[safeFocus]?.path,
      focusedValue: () => rows[safeFocus]?.value,
      focusPath: (path: string) => {
        const nextExpanded = new Set(expanded);
        for (const ancestor of ancestorPaths(path)) nextExpanded.add(ancestor);
        const nextRows = flattenVisible({ value, expanded: nextExpanded });
        const index = nextRows.findIndex((row) => row.path === path);
        if (index === -1) return false;
        hasFocus.current = true;
        setExpanded(nextExpanded);
        focusRow(index);
        return true;
      },
    }),
    [value, rows, safeFocus, expanded, focusRow],
  );

  const onKeyDown = (event: React.KeyboardEvent, index: number) => {
    let buffer: string | undefined;
    if (isTypeaheadKey(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // Single letters double as viewer shortcuts; type-ahead only after the
      // first character so "e" / "c" / "n" keep their shortcut meaning.
      const now = Date.now();
      const continuing = now - typeahead.current.at < 700 && typeahead.current.text !== "";
      typeahead.current = {
        text: continuing ? typeahead.current.text + event.key : event.key,
        at: now,
      };
      if (!continuing) return;
      buffer = typeahead.current.text;
    }
    const action = resolveTreeKey({ key: event.key, rows, index, typeahead: buffer, shiftKey: event.shiftKey });
    switch (action.type) {
      case "none": {
        return;
      }
      case "focus": {
        focusRow(action.index);
        break;
      }
      case "expand": {
        toggle(action.path, true);
        break;
      }
      case "collapse": {
        toggle(action.path, false);
        break;
      }
      case "expandSiblings": {
        setExpanded((previous) => new Set([...previous, ...action.paths]));
        break;
      }
      case "activate":
      case "activateDirect": {
        const row = rows[action.index];
        if (!row) return;
        if (row.expandable) toggle(row.path);
        else if (mode === "pick" && onPick) {
          // Enter opens the "add rule" popover; Shift+Enter adds directly.
          if (action.type === "activateDirect") pick(row);
          else setPickOpenPath(row.path);
        } else return;
        break;
      }
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      // A tree must own tree items: an empty value is a plain labeled group.
      role={rows.length === 0 ? "group" : "tree"}
      aria-label={ariaLabel}
      className={cn("rounded border border-border bg-surface-inset font-mono text-xs", className)}
      onFocus={() => {
        hasFocus.current = true;
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          hasFocus.current = false;
        }
      }}
    >
      {rows.length === 0 ? (
        <div className="p-3 text-muted-foreground">
          {Array.isArray(value) ? "Empty list" : value !== null && typeof value === "object" ? "No fields" : scalarText(value)}
        </div>
      ) : (
        <VirtualList
          items={rows}
          getKey={({ item }) => item.path}
          estimateSize={() => 22}
          scrollToIndex={scrollTo}
          focusable={false}
          className="max-h-[32rem]"
          renderItem={({ item: row, index }) => {
            const highlight = highlights?.get(row.path);
            const isFilterMatch = filterSet.has(row.path);
            const keyText = row.key === undefined ? "" : String(row.key);
            const isNeedleMatch =
              needle !== undefined &&
              needle !== "" &&
              (keyText.toLowerCase().includes(needle) ||
                (!row.expandable &&
                  typeof row.value !== "object" &&
                  String(row.value).toLowerCase().includes(needle)));
            const pickable = mode === "pick" && !row.expandable && onPick !== undefined;
            const described = describePath?.(row.path);
            return (
              <div
                ref={(element) => {
                  if (element) rowRefs.current.set(index, element);
                  else rowRefs.current.delete(index);
                }}
                role="treeitem"
                aria-level={row.level}
                aria-setsize={row.setSize}
                aria-posinset={row.posInSet}
                aria-expanded={row.expandable ? row.expanded : undefined}
                aria-selected={index === safeFocus}
                aria-describedby={
                  highlight ? ruleDomId({ viewerId, ruleId: highlight.ruleId }) : undefined
                }
                data-path={row.path}
                tabIndex={index === safeFocus ? 0 : -1}
                onKeyDown={(event) => onKeyDown(event, index)}
                onClick={() => {
                  setFocusIndex(index);
                  if (row.expandable) toggle(row.path);
                }}
                className={cn(
                  "flex min-h-[22px] [@media(pointer:coarse)]:min-h-11 cursor-default items-start gap-1 px-2 py-0.5 [@media(pointer:coarse)]:py-3 outline-none",
                  index === safeFocus && "bg-hover",
                  "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  isFilterMatch && "bg-status-info/15",
                  isNeedleMatch && "bg-status-degraded/15",
                  !isLowPower && "transition-colors",
                )}
                style={{ paddingLeft: `${(row.level - 1) * 14 + 8}px` }}
              >
                {row.expandable ? (
                  row.expanded ? (
                    <ChevronDown className="mt-0.5 size-3 shrink-0 text-muted-foreground" aria-hidden />
                  ) : (
                    <ChevronRight className="mt-0.5 size-3 shrink-0 text-muted-foreground" aria-hidden />
                  )
                ) : (
                  <span className="inline-block size-3 shrink-0" aria-hidden />
                )}
                {/* One text block, so a long value wraps under its name. */}
                <div className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {row.key !== undefined && (
                    <span className="text-foreground">
                      {/* A labeled top-level field shows its name ("Status
                          code"); the stored key is in the Raw view. */}
                      {described?.label && row.level === 1 ? (
                        <span className="font-sans">{described.label}</span>
                      ) : typeof row.key === "number" ? (
                        row.key
                      ) : (
                        JSON.stringify(row.key).slice(1, -1)
                      )}
                      <span className="text-muted-foreground">: </span>
                    </span>
                  )}
                  {row.expandable ? (
                    <span className="text-muted-foreground">
                      {row.type === "array"
                        ? `[${row.childCount}]`
                        : `{${row.childCount} key${row.childCount === 1 ? "" : "s"}}`}
                    </span>
                  ) : (
                    <ValueText
                      row={row}
                      highlight={highlight}
                      pickable={pickable}
                      pick={pickable ? pickOf(row) : undefined}
                      onPick={(picked) => onPick?.(picked)}
                      unit={described?.unit}
                      name={
                        typeof row.value === "string" ? described?.enumLabels?.[row.value] : undefined
                      }
                      pickOpen={pickOpenPath === row.path}
                      onPickOpenChange={(open) => {
                        // The clicked value's row becomes the active row, so the
                        // tree's focus and the popover agree on one row.
                        if (open) setFocusIndex(index);
                        setPickOpenPath(open ? row.path : undefined);
                      }}
                      onRestoreFocus={() => {
                        hasFocus.current = true;
                        rowRefs.current.get(index)?.focus();
                      }}
                    />
                  )}
                  {highlight && highlight.verdict !== "pass" && (
                    <span className="ml-2 font-sans text-status-down-text">
                      {highlight.verdict === "error" ? "rule error" : "failing"}
                    </span>
                  )}
                </div>
              </div>
            );
          }}
        />
      )}
    </div>
  );
});

function ValueText({
  row,
  highlight,
  pickable,
  pick,
  onPick,
  unit,
  name,
  pickOpen,
  onPickOpenChange,
  onRestoreFocus,
}: {
  row: TreeRow;
  highlight?: ResultHighlight;
  pickable: boolean;
  pick?: ResultPick;
  onPick: (pick: ResultPick) => void;
  unit?: string;
  /** The value in words, where the field names its values. */
  name?: string;
  pickOpen: boolean;
  onPickOpenChange: (open: boolean) => void;
  onRestoreFocus: () => void;
}) {
  const content =
    name ? <span className="font-sans">{name}</span> : typeof row.value === "string" ? <LongString text={row.value} /> : scalarText(row.value);
  const className = cn(
    TYPE_CLASS[row.type],
    highlight?.verdict === "fail" && "underline decoration-status-down decoration-2 underline-offset-2",
    highlight?.verdict === "error" && "underline decoration-status-degraded decoration-dashed decoration-2 underline-offset-2",
    highlight?.verdict === "pass" && "underline decoration-status-up/40 decoration-dotted underline-offset-2",
  );
  if (!pickable || !pick) {
    return (
      <span className={className}>
        {content}
        {unit && typeof row.value === "number" ? <span className="ml-1 text-muted-foreground">{unit}</span> : undefined}
      </span>
    );
  }
  return (
    <PickableValue
      pick={pick}
      onPick={onPick}
      trigger="inline"
      ariaLabel={pickLabel({ path: row.path, value: row.value })}
      className={className}
      open={pickOpen}
      onOpenChange={onPickOpenChange}
      onRestoreFocus={onRestoreFocus}
    >
      {content}
    </PickableValue>
  );
}
