import type { DescribedPath } from "./ResultTree";
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { childJsonPath, type ResultEnvelope, type ResultRuleOutcome, type ResultSection } from "@checkstack/common";
import { Keyboard } from "lucide-react";
import { cn } from "../../utils";
import { Tabs, TabPanel } from "../Tabs";
import { Button } from "../Button";
import { Popover, PopoverContent, PopoverTrigger } from "../Popover";
import {
  BodySectionView,
  copyText,
  HeadersTable,
  StreamView,
  ValueSectionView,
  type SectionViewHandle,
} from "./SectionViews";
import {
  DiffPanel,
  RulesPanel,
  StageStepper,
  ItemErrorsPanel,
  TimingPanel,
  VerdictHeader,
} from "./Panels";
import {
  failingHighlights,
  type ResultHighlight,
  highlightsFromRules,
  indexHighlights,
  verdictAnnouncement,
} from "./highlights.logic";
import { resolveViewerShortcut, sectionItemId, sectionTabDomId, VIEWER_SHORTCUTS } from "./keyboard.logic";
import { sectionTabLabel } from "./format.logic";
import { ImageStrip } from "./ImageStrip";
import {
  entryHolds,
  entryId,
  groupImageSections,
  stripTabLabel,
  type DisplayEntry,
} from "./image-strip.logic";
import { diffResultEnvelopes } from "./diff.logic";
import { useXmlCodecReady } from "./xml-codec";
import type { RenderResultCustomView, ResultPick, ResultViewerMode } from "./types";
import { PickDescribeContext, type DescribePick } from "./PickPopover";

export interface ResultViewerProps {
  result: ResultEnvelope;
  /** `inspect` (default) reads a result; `pick` turns scalar values into "add rule" buttons. */
  mode?: ResultViewerMode;
  /**
   * Called with the picked value in pick mode: from the value's popover
   * ("Add rule"), or directly on Shift+click / Shift+Enter.
   */
  onPick?: (pick: ResultPick) => void;
  /**
   * The rule sentence a pick's popover suggests ("Status code is 503").
   * Default: "<label> <operator> <value>".
   */
  describePick?: DescribePick;
  /** Show a structural diff against this result (e.g. the last healthy run). */
  compareTo?: ResultEnvelope;
  /** Label of the comparison ("last healthy run"). */
  compareLabel?: string;
  /** Shows "Run again" (also the `r` shortcut). */
  onRunAgain?: () => void;
  /** True while a re-run is in flight. */
  pending?: boolean;
  density?: "comfortable" | "compact";
  /**
   * Host-supplied custom view (e.g. a collector's own viewer). Return
   * `undefined` to use the standard sections; a throw also falls back.
   * The Raw toggle always shows the standard view.
   */
  renderCustomView?: RenderResultCustomView;
  /** Keep the verdict header pinned while scrolling (default true). */
  stickyHeader?: boolean;
  className?: string;
}

class CustomViewBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode; resetKey: unknown },
  { failed: boolean; resetKey: unknown }
> {
  state = { failed: false, resetKey: this.props.resetKey };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  static getDerivedStateFromProps(
    props: { resetKey: unknown },
    state: { failed: boolean; resetKey: unknown },
  ) {
    return props.resetKey === state.resetKey ? null : { failed: false, resetKey: props.resetKey };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

/**
 * Renders any {@link ResultEnvelope}: verdict header, transport stages, rules
 * (with in-place highlights), timing waterfall and per-section views
 * (JSON / XML tree, text, headers, streams, binary). Large bodies parse off
 * the main thread and every list is virtualized.
 */
export function ResultViewer({
  result,
  mode = "inspect",
  onPick,
  describePick,
  compareTo,
  compareLabel = "the comparison run",
  onRunAgain,
  pending,
  density = "comfortable",
  renderCustomView,
  stickyHeader = true,
  className,
}: ResultViewerProps) {
  const viewerId = `rv${useId().replaceAll(":", "")}`;
  const [activeSection, setActiveSection] = useState<string>(() => preferredSection(result));
  const [raw, setRaw] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  const [failingCursor, setFailingCursor] = useState(-1);
  const sectionRefs = useRef(new Map<string, SectionViewHandle | null>());

  const highlights = useMemo(() => highlightsFromRules(result.rules), [result.rules]);
  const highlightIndex = useMemo(() => indexHighlights(highlights), [highlights]);
  const failing = useMemo(() => failingHighlights(highlights), [highlights]);
  // Comparing diffs parsed bodies, XML ones included: load the lazy XML parser
  // first so an XML body diffs structurally instead of as text.
  const xmlReady = useXmlCodecReady({ enabled: compareTo !== undefined });
  const diff = useMemo(
    () => (compareTo ? diffResultEnvelopes({ before: compareTo, after: result }) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- xmlReady re-runs the diff once the XML parser has loaded
    [compareTo, result, xmlReady],
  );
  const assertableLabels = useMemo(() => {
    const map = new Map<string, DescribedPath>();
    for (const field of result.assertable ?? []) {
      map.set(`${field.sectionId ?? ""}|${childJsonPath({ parent: "$", key: field.field })}`, {
        label: field.label,
        unit: field.unit,
        ...(field.enumLabels ? { enumLabels: field.enumLabels } : {}),
      });
    }
    return map;
  }, [result.assertable]);

  // Announce verdict changes (re-runs), not the first render.
  const previous = useRef<ResultEnvelope | undefined>(undefined);
  useEffect(() => {
    if (previous.current && previous.current !== result) {
      setAnnouncement(verdictAnnouncement(result));
    }
    previous.current = result;
    if (!result.sections.some((section) => section.id === activeSection)) {
      setActiveSection(preferredSection(result));
    }
  }, [result, activeSection]);

  const jumpTo = useCallback(
    ({ sectionId, path }: { sectionId: string; path: string }) => {
      setActiveSection(sectionId);
      setRaw(false);
      // The section may mount on this render; focus after it does.
      requestAnimationFrame(() => {
        sectionRefs.current.get(sectionId)?.focusPath?.(path);
      });
    },
    [],
  );

  const onJumpRule = useCallback(
    (rule: ResultRuleOutcome) => {
      if (rule.location) jumpTo(rule.location);
    },
    [jumpTo],
  );

  const onKeyDown = (event: React.KeyboardEvent) => {
    const shortcut = resolveViewerShortcut({
      key: event.key,
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey,
      inTextField: isTextField(event.target),
    });
    if (!shortcut) return;
    const active = sectionRefs.current.get(activeSection);
    switch (shortcut.type) {
      case "focusFilter": {
        active?.focusFilter?.();
        break;
      }
      case "expandAll": {
        active?.expandAll?.();
        break;
      }
      case "collapseAll": {
        active?.collapseAll?.();
        break;
      }
      case "copyPath": {
        const path = active?.focusedPath?.();
        if (path) void copyText(path);
        break;
      }
      case "copyValue": {
        const value = active?.focusedValue?.();
        if (value !== undefined) {
          void copyText(typeof value === "string" ? value : JSON.stringify(value, null, 2));
        }
        break;
      }
      case "nextFailing":
      case "previousFailing": {
        if (failing.length === 0) return;
        const backwards = shortcut.type === "previousFailing";
        const next =
          failingCursor < 0
            ? backwards
              ? failing.length - 1
              : 0
            : (failingCursor + (backwards ? -1 : 1) + failing.length) % failing.length;
        setFailingCursor(next);
        const target = failing[next]!;
        jumpTo({ sectionId: target.sectionId, path: target.path });
        break;
      }
      case "selectSection": {
        // The tabs are display entries (a run of screenshots is ONE tab), so
        // the number keys count entries, not raw sections.
        const entry = groupImageSections({ sections: result.sections })[shortcut.index];
        if (!entry) return;
        const section = { id: entryId({ entry }) };
        setActiveSection(section.id);
        // The focused row belongs to the section being hidden: without this,
        // focus falls to <body> and every later shortcut goes nowhere.
        globalThis.requestAnimationFrame(() => {
          document
            .querySelector<HTMLElement>(`#${CSS.escape(sectionTabDomId({ viewerId, sectionId: section.id }))}`)
            ?.focus();
        });
        break;
      }
      case "runAgain": {
        if (!onRunAgain || pending) return;
        onRunAgain();
        break;
      }
      case "help": {
        setHelpOpen(true);
        break;
      }
    }
    event.preventDefault();
  };

  const standard = (
    <StandardSections
      result={result}
      viewerId={viewerId}
      mode={mode}
      onPick={onPick}
      raw={raw}
      activeSection={activeSection}
      setActiveSection={setActiveSection}
      highlightIndex={highlightIndex}
      sectionRefs={sectionRefs.current}
      describe={(sectionId, path) =>
        assertableLabels.get(`${sectionId}|${path}`) ?? assertableLabels.get(`|${path}`)
      }
    />
  );

  let body: React.ReactNode = standard;
  if (renderCustomView && !raw) {
    body = (
      <CustomViewBoundary fallback={standard} resetKey={result}>
        <CustomView render={renderCustomView} props={{ mode, onPick, highlights, standard }} fallback={standard} />
      </CustomViewBoundary>
    );
  }

  const pad = density === "compact" ? "gap-2 p-2" : "gap-3 p-3";

  return (
    <PickDescribeContext.Provider value={describePick}>
      <div
        className={cn("rounded-lg border border-border bg-card text-foreground", className)}
        onKeyDown={onKeyDown}
        data-result-viewer=""
      >
        <VerdictHeader result={result} onRunAgain={onRunAgain} running={pending} sticky={stickyHeader} />
        <div aria-live="polite" role="status" className="sr-only">
          {announcement}
        </div>
        <div className={cn("flex flex-col", pad)}>
          {result.stage && <StageStepper stage={result.stage} />}
          {diff && <DiffPanel diff={diff} compareLabel={compareLabel} />}
          {result.itemErrors && result.itemErrors.length > 0 && <ItemErrorsPanel result={result} />}
          <RulesPanel result={result} viewerId={viewerId} onJump={onJumpRule} />
          {result.timings && result.timings.phases.length > 0 && <TimingPanel timings={result.timings} />}
          {result.sections.length > 0 && (
            <div className="flex items-center justify-end gap-2">
              <Button
                size="sm"
                variant={raw ? "secondary" : "ghost"}
                aria-pressed={raw}
                onClick={() => setRaw((value) => !value)}
              >
                Raw
              </Button>
              <Popover open={helpOpen} onOpenChange={setHelpOpen}>
                <PopoverTrigger asChild>
                  <Button size="sm" variant="ghost" aria-label="Keyboard shortcuts">
                    <Keyboard className="size-3.5" aria-hidden />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-72 p-3">
                  <h4 className="mb-2 text-xs font-medium text-foreground">Keyboard shortcuts</h4>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                    {VIEWER_SHORTCUTS.map((shortcut) => (
                      <React.Fragment key={shortcut.keys}>
                        <dt className="font-mono text-foreground">{shortcut.keys}</dt>
                        <dd className="text-muted-foreground">{shortcut.label}</dd>
                      </React.Fragment>
                    ))}
                  </dl>
                </PopoverContent>
              </Popover>
            </div>
          )}
          {body}
        </div>
      </div>
    </PickDescribeContext.Provider>
  );
}

function CustomView({
  render,
  props,
  fallback,
}: {
  render: RenderResultCustomView;
  props: Parameters<RenderResultCustomView>[0];
  fallback: React.ReactNode;
}) {
  const node = render(props);
  return <>{node === undefined || node === null ? fallback : node}</>;
}

/** The first section a rule fails in, else the first section. */
function preferredSection(result: ResultEnvelope): string {
  const failing = result.rules?.find((rule) => rule.state !== "pass" && rule.location);
  return failing?.location?.sectionId ?? result.sections[0]?.id ?? "";
}

function StandardSections({
  result,
  viewerId,
  mode,
  onPick,
  raw,
  activeSection,
  setActiveSection,
  highlightIndex,
  sectionRefs,
  describe,
}: {
  result: ResultEnvelope;
  viewerId: string;
  mode: ResultViewerMode;
  onPick?: (pick: ResultPick) => void;
  raw: boolean;
  activeSection: string;
  setActiveSection: (id: string) => void;
  highlightIndex: Map<string, Map<string, ResultHighlight>>;
  sectionRefs: Map<string, SectionViewHandle | null>;
  describe: (sectionId: string, path: string) => DescribedPath | undefined;
}) {
  if (result.sections.length === 0) return null;
  const entries = groupImageSections({ sections: result.sections });
  const tabId = (entry: DisplayEntry) => sectionItemId({ viewerId, sectionId: entryId({ entry }) });
  const active =
    entries.find((entry) => entryHolds({ entry, sectionId: activeSection })) ?? (entries[0] as DisplayEntry);
  return (
    <div className="flex flex-col gap-2">
      {entries.length > 1 && (
        <Tabs
          items={entries.map((entry) => {
            if (entry.kind === "strip") {
              return { id: tabId(entry), label: stripTabLabel({ images: entry.images }) };
            }
            const failingCount = [...(highlightIndex.get(entry.section.id)?.values() ?? [])].filter(
              (highlight) => highlight.verdict !== "pass",
            ).length;
            return {
              id: tabId(entry),
              label: sectionTabLabel(entry.section),
              ...(failingCount > 0 ? { count: { problems: failingCount } } : {}),
            };
          })}
          value={tabId(active)}
          onValueChange={(id) => {
            const entry = entries.find((candidate) => tabId(candidate) === id);
            if (entry) setActiveSection(entryId({ entry }));
          }}
        />
      )}
      {entries.map((entry) => (
        <TabPanel key={entryId({ entry })} id={tabId(entry)} activeTab={tabId(active)}>
          {entry.kind === "strip" ? (
            <ImageStrip images={entry.images} />
          ) : (
            <>
              {entries.length === 1 && (
                <h3 className="mb-2 text-xs font-medium text-muted-foreground">{sectionTabLabel(entry.section)}</h3>
              )}
              <SectionView
                section={entry.section}
                viewerId={viewerId}
                mode={mode}
                onPick={onPick}
                raw={raw}
                highlights={highlightIndex.get(entry.section.id)}
                handleRef={(handle) => sectionRefs.set(entry.section.id, handle)}
                describe={(path) => describe(entry.section.id, path)}
              />
            </>
          )}
        </TabPanel>
      ))}
    </div>
  );
}

function SectionView({
  section,
  viewerId,
  mode,
  onPick,
  raw,
  highlights,
  handleRef,
  describe,
}: {
  section: ResultSection;
  viewerId: string;
  mode: ResultViewerMode;
  onPick?: (pick: ResultPick) => void;
  raw: boolean;
  highlights?: ReadonlyMap<string, ResultHighlight>;
  handleRef: (handle: SectionViewHandle | null) => void;
  describe: (path: string) => DescribedPath | undefined;
}) {
  switch (section.kind) {
    case "body": {
      return (
        <BodySectionView
          ref={handleRef}
          section={section}
          viewerId={viewerId}
          mode={mode}
          onPick={onPick}
          highlights={highlights}
          forceRaw={raw}
        />
      );
    }
    case "value": {
      return (
        <ValueSectionView
          ref={handleRef}
          section={section}
          viewerId={viewerId}
          mode={mode}
          onPick={onPick}
          highlights={highlights}
          forceRaw={raw}
          describePath={describe}
        />
      );
    }
    case "headers": {
      return <HeadersTable section={section} mode={mode} onPick={onPick} highlights={highlights} />;
    }
    case "stream": {
      return <StreamView ref={handleRef} section={section} />;
    }
  }
}
