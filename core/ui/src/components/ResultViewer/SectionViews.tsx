import React, {
  forwardRef,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  ResultBodySection,
  ResultHeadersSection,
  ResultStreamSection,
  ResultValueSection,
} from "@checkstack/common";
import { countLabel } from "@checkstack/common";
import { getXmlCodec } from "./xml-codec";
import { cn } from "../../utils";
import { VirtualList } from "../VirtualList";
import { SegmentedControl } from "../SegmentedControl";
import { Button } from "../Button";
import { SearchInput } from "../SearchInput";
import { ResultTree, type ResultTreeHandle } from "./ResultTree";
import { useParsedBody } from "./useParsedBody";
import { prefersRaw, prettyText, type ParsedBody } from "./tree.logic";
import {
  base64ToBytes,
  hexPreview,
  stripAnsi,
  toLines,
  truncationNotice,
} from "./format.logic";
import { formatBytes } from "../../formatting";
import {
  filterSummary,
  runFilter,
  shouldOfferFilter,
  stepMatch,
  textMatchLines,
  textMatchRows,
} from "./filter.logic";
import { flattenVisible, allContainerPaths } from "./tree.logic";
import type { ResultHighlight } from "./highlights.logic";
import type { ResultPick, ResultViewerMode } from "./types";
import { TableScroller } from "../TableScroller/TableScroller";
import { PickableValue } from "./PickPopover";

/** Imperative handle the viewer uses for its shortcuts. */
export interface SectionViewHandle {
  expandAll?: () => void;
  collapseAll?: () => void;
  focusedPath?: () => string | undefined;
  focusedValue?: () => unknown;
  focusPath?: (path: string) => boolean;
  focusFilter?: () => void;
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard?.writeText(text);
  } catch {
    // Clipboard denied (insecure context); nothing else to do.
  }
}

// --------------------------------------------------------------------------
// Virtualized text lines
// --------------------------------------------------------------------------

function TextLines({
  lines,
  needle,
  activeLine,
  ariaLabel,
  className,
}: {
  lines: ReadonlyArray<string>;
  needle?: string;
  activeLine?: number;
  ariaLabel: string;
  className?: string;
}) {
  const indexed = useMemo(
    () => lines.map((text, index) => ({ text, index })),
    [lines],
  );
  return (
    <div
      className={cn(
        "rounded border border-border bg-surface-inset font-mono text-xs",
        className,
      )}
    >
      {/* The scroll container itself is the named, focusable region, so
          keyboard users can scroll it (axe scrollable-region-focusable). */}
      <VirtualList
        ariaLabel={ariaLabel}
        items={indexed}
        getKey={({ item }) => String(item.index)}
        estimateSize={() => 18}
        scrollToIndex={
          activeLine !== undefined && activeLine >= 0 ? activeLine : undefined
        }
        className="max-h-[32rem]"
        renderItem={({ item }) => {
          const matched = needle
            ? item.text.toLowerCase().includes(needle)
            : false;
          return (
            <div
              className={cn(
                "flex gap-3 whitespace-pre px-2",
                matched && "bg-status-degraded/15",
                item.index === activeLine && "bg-status-info/20",
              )}
            >
              <span
                className="w-10 shrink-0 select-none text-right text-muted-foreground"
                aria-hidden
              >
                {item.index + 1}
              </span>
              <span className="text-foreground">
                {item.text === "" ? " " : item.text}
              </span>
            </div>
          );
        }}
      />
    </div>
  );
}

// --------------------------------------------------------------------------
// Filter bar
// --------------------------------------------------------------------------

function FilterBar({
  inputRef,
  query,
  onQuery,
  summary,
  onStep,
  placeholder,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  query: string;
  onQuery: (query: string) => void;
  summary?: string;
  onStep: (backwards: boolean) => void;
  placeholder: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SearchInput
        ref={inputRef}
        value={query}
        onValueChange={onQuery}
        ariaLabel="Filter"
        placeholder={placeholder}
        controlSize="sm"
        className="min-w-48 flex-1"
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onStep(event.shiftKey);
          }
          // The field itself clears on Escape; leaving it hands the keyboard
          // back to the tree's shortcuts.
          if (event.key === "Escape") event.currentTarget.blur();
        }}
      />
      {summary && (
        <span role="status" className="text-xs text-muted-foreground">
          {summary}
        </span>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------
// Tree with filter (shared by body + value sections)
// --------------------------------------------------------------------------

const TreeWithFilter = forwardRef<
  SectionViewHandle,
  {
    value: unknown;
    sectionId: string;
    label: string;
    viewerId: string;
    mode: ResultViewerMode;
    onPick?: (pick: ResultPick) => void;
    highlights?: ReadonlyMap<string, ResultHighlight>;
    describePath?: (
      path: string,
    ) => { label?: string; unit?: string } | undefined;
  }
>(function TreeWithFilter(props, ref) {
  const treeRef = useRef<ResultTreeHandle>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [matchIndex, setMatchIndex] = useState(-1);
  const filter = useMemo(
    () => runFilter({ query, value: props.value, hasTree: true }),
    [query, props.value],
  );
  const textMatches = useMemo(() => {
    if (filter.kind !== "text") return [];
    // Text search runs over every node (expanded or not).
    return textMatchRows({
      rows: flattenVisible({
        value: props.value,
        expanded: allContainerPaths({ value: props.value }),
      }),
      needle: filter.needle,
    });
  }, [filter, props.value]);
  const allRows = useMemo(
    () =>
      filter.kind === "text"
        ? flattenVisible({
            value: props.value,
            expanded: allContainerPaths({ value: props.value }),
          })
        : [],
    [filter.kind, props.value],
  );

  useImperativeHandle(ref, () => ({
    expandAll: () => treeRef.current?.expandAll(),
    collapseAll: () => treeRef.current?.collapseAll(),
    focusedPath: () => treeRef.current?.focusedPath(),
    focusedValue: () => treeRef.current?.focusedValue(),
    focusPath: (path) => treeRef.current?.focusPath(path) ?? false,
    focusFilter: () => inputRef.current?.focus(),
  }));

  const step = (backwards: boolean) => {
    if (filter.kind === "jsonPath") {
      const next = stepMatch({
        matches: filter.paths.map((_, index) => index),
        current: matchIndex,
        backwards,
      });
      setMatchIndex(next);
      const path = filter.paths[next];
      if (path) treeRef.current?.focusPath(path);
      return;
    }
    if (filter.kind === "text") {
      const next = stepMatch({
        matches: textMatches.map((_, i) => i),
        current: matchIndex,
        backwards,
      });
      setMatchIndex(next);
      const row = allRows[textMatches[next] ?? -1];
      if (row) treeRef.current?.focusPath(row.path);
    }
  };

  // A flat handful of fields needs no filter; a large or nested value does.
  const offerFilter = useMemo(() => shouldOfferFilter({ value: props.value }), [props.value]);

  return (
    <div className="flex flex-col gap-2">
      {offerFilter && (
        <FilterBar
          inputRef={inputRef}
          query={query}
          onQuery={(next) => {
            setQuery(next);
            setMatchIndex(-1);
          }}
          summary={filterSummary({ filter, textMatches: textMatches.length })}
          onStep={step}
          placeholder="Filter: $.data.items[*].id or text"
        />
      )}
      <ResultTree
        ref={treeRef}
        value={props.value}
        sectionId={props.sectionId}
        ariaLabel={props.label}
        viewerId={props.viewerId}
        mode={props.mode}
        onPick={props.onPick}
        highlights={props.highlights}
        filterPaths={filter.kind === "jsonPath" ? filter.paths : undefined}
        needle={filter.kind === "text" ? filter.needle : undefined}
        describePath={props.describePath}
      />
    </div>
  );
});

// --------------------------------------------------------------------------
// Text with search (pretty / raw / streams)
// --------------------------------------------------------------------------

const SearchableText = forwardRef<
  SectionViewHandle,
  { text: string; ariaLabel: string; banner?: string }
>(function SearchableText({ text, ariaLabel, banner }, ref) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [matchIndex, setMatchIndex] = useState(-1);
  const lines = useMemo(() => toLines(text), [text]);
  const needle = query.trim().toLowerCase();
  const matches = useMemo(
    () => (needle ? textMatchLines({ lines, needle }) : []),
    [lines, needle],
  );
  useImperativeHandle(ref, () => ({
    focusFilter: () => inputRef.current?.focus(),
  }));
  return (
    <div className="flex flex-col gap-2">
      {banner && <TruncationBanner text={banner} />}
      <FilterBar
        inputRef={inputRef}
        query={query}
        onQuery={(next) => {
          setQuery(next);
          setMatchIndex(-1);
        }}
        summary={
          needle
            ? filterSummary({
                filter: { kind: "text", needle },
                textMatches: matches.length,
              })
            : undefined
        }
        onStep={(backwards) =>
          setMatchIndex(
            stepMatch({
              matches: matches.map((_, i) => i),
              current: matchIndex,
              backwards,
            }),
          )
        }
        placeholder="Search text"
      />
      <TextLines
        lines={lines}
        needle={needle || undefined}
        activeLine={matches[matchIndex]}
        ariaLabel={ariaLabel}
      />
    </div>
  );
});

function TruncationBanner({ text }: { text: string }) {
  return (
    <div className="rounded border border-status-degraded bg-card px-3 py-1.5 text-xs text-status-degraded-text">
      {text}
    </div>
  );
}

// --------------------------------------------------------------------------
// Body
// --------------------------------------------------------------------------

type BodyMode = "tree" | "pretty" | "raw";

export const BodySectionView = forwardRef<
  SectionViewHandle,
  {
    section: ResultBodySection;
    viewerId: string;
    mode: ResultViewerMode;
    onPick?: (pick: ResultPick) => void;
    highlights?: ReadonlyMap<string, ResultHighlight>;
    forceRaw?: boolean;
  }
>(function BodySectionView(
  { section, viewerId, mode, onPick, highlights, forceRaw },
  ref,
) {
  const tooBig = prefersRaw({ byteLength: section.text.length });
  const [renderAnyway, setRenderAnyway] = useState(false);
  const wantsTree = !section.binary && (!tooBig || renderAnyway);
  const state = useParsedBody({
    text: section.text,
    contentType: section.contentType,
    enabled: wantsTree,
  });
  const parsed = state.status === "ready" ? state.parsed : undefined;
  const treeable = parsed !== undefined && parsed.format !== "text";
  const nodeHeavy =
    treeable && prefersRaw({ byteLength: 0, nodeCount: parsed.nodeCount });
  const [bodyMode, setBodyMode] = useState<BodyMode | undefined>();
  const defaultMode: BodyMode =
    treeable && (!nodeHeavy || renderAnyway) ? "tree" : "raw";
  const effectiveMode: BodyMode = forceRaw ? "raw" : (bodyMode ?? defaultMode);
  const innerRef = useRef<SectionViewHandle>(null);
  useImperativeHandle(ref, () => ({
    expandAll: () => innerRef.current?.expandAll?.(),
    collapseAll: () => innerRef.current?.collapseAll?.(),
    focusedPath: () => innerRef.current?.focusedPath?.(),
    focusedValue: () => innerRef.current?.focusedValue?.(),
    focusPath: (path) => {
      if (effectiveMode !== "tree" && treeable) setBodyMode("tree");
      return innerRef.current?.focusPath?.(path) ?? false;
    },
    focusFilter: () => innerRef.current?.focusFilter?.(),
  }));

  const banner = truncationNotice({
    truncatedAt: section.truncatedAt,
    byteLength: section.byteLength,
  });
  const pretty = useMemoPretty({
    parsed,
    text: section.text,
    enabled: effectiveMode === "pretty",
  });

  if (section.binary) {
    return <BinaryView section={section} banner={banner} />;
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl<BodyMode>
          ariaLabel="Body view"
          value={effectiveMode}
          onValueChange={(next) => setBodyMode(next)}
          size="sm"
          options={[
            ...(treeable ? [{ value: "tree" as const, label: "Tree" }] : []),
            ...(treeable
              ? [{ value: "pretty" as const, label: "Pretty" }]
              : []),
            { value: "raw" as const, label: "Raw" },
          ]}
        />
        {section.contentType && (
          <span className="font-mono text-xs text-muted-foreground">
            {section.contentType}
          </span>
        )}
        {parsed?.format === "text" && "error" in parsed && parsed.error && (
          <span className="text-xs text-muted-foreground">{parsed.error}</span>
        )}
      </div>
      {(tooBig || nodeHeavy) && !renderAnyway && (
        <div className="flex items-center gap-2 rounded border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground">
          This body is large ({formatBytes(section.byteLength)}), so it opens as
          raw text.
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setRenderAnyway(true)}
          >
            Render as tree anyway
          </Button>
        </div>
      )}
      {state.status === "parsing" && effectiveMode === "tree" ? (
        <div
          role="status"
          className="h-40 rounded border border-border bg-surface-inset p-3 text-xs text-muted-foreground"
        >
          Parsing {formatBytes(section.byteLength)}…
        </div>
      ) : effectiveMode === "tree" && treeable ? (
        <>
          {banner && <TruncationBanner text={banner} />}
          <TreeWithFilter
            ref={innerRef}
            value={parsed.value}
            sectionId={section.id}
            label={section.label}
            viewerId={viewerId}
            mode={mode}
            onPick={onPick}
            highlights={highlights}
          />
        </>
      ) : (
        <SearchableText
          ref={innerRef}
          text={effectiveMode === "pretty" ? pretty : section.text}
          ariaLabel={section.label}
          banner={banner}
        />
      )}
    </div>
  );
});

function useMemoPretty({
  parsed,
  text,
  enabled,
}: {
  parsed: ParsedBody | undefined;
  text: string;
  enabled: boolean;
}): string {
  return useMemo(() => {
    if (!enabled || !parsed) return text;
    if (parsed.format === "json") return prettyText(parsed.value);
    if (parsed.format === "xml") {
      try {
        // A parsed XML body implies the codec loaded (it built `parsed`).
        const builder = getXmlCodec()?.builder;
        return builder ? String(builder.build(parsed.value)) : text;
      } catch {
        return text;
      }
    }
    return text;
  }, [parsed, text, enabled]);
}

function BinaryView({
  section,
  banner,
}: {
  section: ResultBodySection;
  banner?: string;
}) {
  const rows = useMemo(
    () => hexPreview({ bytes: base64ToBytes(section.text) }),
    [section.text],
  );
  return (
    <div className="flex flex-col gap-2">
      {banner && <TruncationBanner text={banner} />}
      <p className="text-xs text-muted-foreground">
        Binary content ({section.contentType ?? "unknown type"},{" "}
        {formatBytes(section.byteLength)}). It is not rendered as text. First{" "}
        {countLabel({ count: Math.min(256, section.byteLength), singular: "byte" })}:
      </p>
      <pre
        aria-label="Hex preview"
        className="overflow-x-auto rounded border border-border bg-surface-inset p-2 font-mono text-xs text-foreground"
      >
        {rows
          .map((row) => `${row.offset}  ${row.hex.padEnd(47)}  ${row.ascii}`)
          .join("\n")}
      </pre>
    </div>
  );
}

// --------------------------------------------------------------------------
// Value / headers / streams
// --------------------------------------------------------------------------

export const ValueSectionView = forwardRef<
  SectionViewHandle,
  {
    section: ResultValueSection;
    viewerId: string;
    mode: ResultViewerMode;
    onPick?: (pick: ResultPick) => void;
    highlights?: ReadonlyMap<string, ResultHighlight>;
    forceRaw?: boolean;
    describePath?: (
      path: string,
    ) => { label?: string; unit?: string } | undefined;
  }
>(function ValueSectionView({ section, forceRaw, ...rest }, ref) {
  const raw = useMemo(() => prettyText(section.value), [section.value]);
  if (forceRaw)
    return <SearchableText ref={ref} text={raw} ariaLabel={section.label} />;
  return (
    <TreeWithFilter
      ref={ref}
      value={section.value}
      sectionId={section.id}
      label={section.label}
      {...rest}
    />
  );
});

export function HeadersTable({
  section,
  mode,
  onPick,
  highlights,
}: {
  section: ResultHeadersSection;
  mode: ResultViewerMode;
  onPick?: (pick: ResultPick) => void;
  highlights?: ReadonlyMap<string, ResultHighlight>;
}) {
  const masked = new Set(
    (section.masked ?? []).map((name) => name.toLowerCase()),
  );
  const entries = section.entries.toSorted(([a], [b]) =>
    a.toLowerCase().localeCompare(b.toLowerCase()),
  );
  return (
    <div className="overflow-clip rounded border border-border bg-card">
      <TableScroller ariaLabel={section.label}>
        <table className="w-full text-left text-xs">
          <caption className="sr-only">{section.label}</caption>
          <thead className="bg-surface-inset text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-1.5 font-medium">
                Name
              </th>
              <th scope="col" className="px-3 py-1.5 font-medium">
                Value
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map(([name, value]) => {
              const path = `$[${JSON.stringify(name.toLowerCase())}]`;
              const isMasked = masked.has(name.toLowerCase());
              const highlight = highlights?.get(path);
              return (
                <tr key={name} className="border-t border-border">
                  <th
                    scope="row"
                    className="whitespace-nowrap px-3 py-1 font-mono font-normal text-foreground"
                  >
                    {name}
                  </th>
                  <td
                    className={cn(
                      "px-3 py-1 font-mono [overflow-wrap:anywhere]",
                      highlight?.verdict === "fail" &&
                        "underline decoration-status-down decoration-2",
                    )}
                  >
                    {mode === "pick" && onPick && !isMasked ? (
                      <PickableValue
                        pick={{
                          sectionId: section.id,
                          path,
                          value,
                          label: name,
                          suggestedOperator: "equals",
                        }}
                        onPick={onPick}
                        ariaLabel={`Add rule for header ${name}, value ${JSON.stringify(value)}, text`}
                      >
                        {value}
                      </PickableValue>
                    ) : (
                      <span
                        className={
                          isMasked ? "text-muted-foreground" : "text-foreground"
                        }
                      >
                        {value}
                      </span>
                    )}
                    {isMasked && (
                      <span className="ml-2 font-sans text-muted-foreground">
                        (masked: sensitive header)
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroller>
    </div>
  );
}

export const StreamView = forwardRef<
  SectionViewHandle,
  { section: ResultStreamSection }
>(function StreamView({ section }, ref) {
  const text = useMemo(() => stripAnsi(section.text), [section.text]);
  return (
    <SearchableText
      ref={ref}
      text={text}
      ariaLabel={section.label}
      banner={truncationNotice({ truncatedAt: section.truncatedAt })}
    />
  );
});
