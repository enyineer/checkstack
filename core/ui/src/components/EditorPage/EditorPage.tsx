import { withoutFullStop } from "@checkstack/common/host";
import React from "react";
import { AlertTriangle, Check, ChevronDown, ChevronUp, RotateCcw, X } from "lucide-react";
import { cn, focusRing, touchTarget, touchTargetHeight } from "../../utils";
import { Badge } from "../Badge";
import { Button } from "../Button";
import { CancelButton } from "../CancelButton";
import { findFieldElement, focusField } from "../field-element";
import { useAfterValidatorLoad } from "../DynamicForm/ajv-loader";
import { DropdownMenuItem, MenuList } from "../Menu";
import { Popover, PopoverContent, PopoverTrigger } from "../Popover";
import { IssueRevealContext } from "./issue-reveal";
import { steadyPress } from "./steady-press";
import {
  getShellScrollMetrics,
  getShellStickyTopInset,
  isShellAtBottom,
  subscribeShellScroll,
  useShellBottomBar,
} from "../../shell-scroll";
import {
  activeSectionAt,
  anchorScrollBlock,
  editorSaveState,
  editorSectionAnchor,
  isSaveShortcut,
  issueCountsBySection,
  shouldShowSectionIndex,
  sectionOfAnchor,
  shortenAtWord,
  type EditorIssue,
  type EditorSaveResult,
  type EditorSectionDef,
} from "./editor-page.logic";

/*
 * The full-page editor kit: an editor is ONE scrolling page with ONE Save, not
 * a dialog. Sections hold the fields (collapsible, with a one-line summary
 * when collapsed), a sticky index on wide screens jumps between them, and a
 * sticky save bar says what blocks the save (with jump links), offers Discard
 * and the one Save. Ctrl/Cmd+S saves. The health-check editor is the reference.
 *
 * @example
 * const sections = [{ id: "basics", title: "Basics" }, { id: "schedule", title: "Schedule" }];
 * const editor = useEditorSections({ prefix: "mt", sections, issues });
 * useSaveShortcut({ onSave: save, pending: create.isPending });
 * <PageLayout title="Schedule maintenance" maxWidth="full">
 *   <EditorBody index={editor.indexProps}>
 *     <EditorSection {...editor.sectionProps("basics")} summary="...">...</EditorSection>
 *     <EditorSaveBar mode="create" issues={issues} onJump={editor.jumpTo} ... />
 *   </EditorBody>
 * </PageLayout>
 */

export interface EditorSectionProps {
  /** DOM id of the section (see `editorSectionAnchor`). */
  anchor: string;
  title: string;
  /** One line under the title (shown expanded). */
  description?: React.ReactNode;
  /** Expanded: the full content. Collapsed: the one-line summary and "Edit". */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  /** One line describing the section's current values (collapsed view). */
  summary?: React.ReactNode;
  /** Save blockers in this section. */
  issueCount?: number;
  /** Section header actions (shown when expanded). */
  actions?: React.ReactNode;
  /** Offer Collapse / Edit. Off: always expanded, no toggle. */
  collapsible?: boolean;
  children: React.ReactNode;
}

/**
 * One section of an editor page: an opaque card with a heading. Progressive
 * disclosure: a collapsed section shows a one-line summary with "Edit".
 * Collapsed content stays MOUNTED (hidden) so unsaved values survive.
 */
export function EditorSection({
  anchor,
  title,
  description,
  expanded = true,
  onExpandedChange,
  summary,
  issueCount = 0,
  actions,
  collapsible = false,
  children,
}: EditorSectionProps): React.ReactElement {
  const contentId = `${anchor}-content`;
  const open = collapsible ? expanded : true;
  const reveal = React.useContext(IssueRevealContext);
  const shownIssues = reveal && !reveal.revealed ? 0 : issueCount;
  return (
    <section
      id={anchor}
      aria-labelledby={`${anchor}-title`}
      className="scroll-mt-20 rounded-lg border border-border bg-card"
    >
      <header
        className={cn(
          "flex flex-wrap gap-x-3 gap-y-3 px-5 py-4 sm:flex-nowrap",
          // A title alone stands level with its toggle.
          (open ? description : summary) ? "items-start" : "items-center",
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {/* Focusable (not tabbable): a jump moves focus here. */}
            <h2 id={`${anchor}-title`} tabIndex={-1} className="text-base font-semibold outline-none">
              {title}
            </h2>
            {shownIssues > 0 && <Badge variant="destructive">{shownIssues} to fix</Badge>}
          </div>
          {open && description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
          {!open && summary && <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground lg:line-clamp-1">{summary}</p>}
        </div>
        {/* On a phone the actions get their own line under the description; beside
            it they would squeeze the text to a few words per line. */}
        {open && actions && (
          <div className="flex items-center gap-2 max-sm:order-last max-sm:basis-full max-sm:flex-wrap sm:shrink-0">
            {actions}
          </div>
        )}
        <div className="flex shrink-0 items-center gap-2 empty:hidden">
          {collapsible && onExpandedChange && (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={open}
              aria-controls={contentId}
              onClick={() => onExpandedChange(!open)}
            >
              {open ? (
                <ChevronUp className="h-4 w-4" aria-hidden />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden />
              )}
              {/* Icon-only on a phone: the text would push the title around. */}
              <span className="max-sm:sr-only">{open ? "Collapse" : "Expand"}</span>
            </Button>
          )}
        </div>
      </header>
      <div id={contentId} hidden={!open} className="space-y-6 border-t border-border px-5 py-5">
        {children}
      </div>
    </section>
  );
}

export interface EditorSectionIndexProps {
  sections: ReadonlyArray<EditorSectionDef & { anchor: string }>;
  issues: Readonly<Record<string, number>>;
  /** The section being read (`useActiveSection`). */
  active?: string;
  onJump: (anchor: string) => void;
}

/**
 * The sticky index of the page's sections, with each section's blocker count
 * and the section being read marked. Shown from 1440px: narrower, the editor
 * column needs the room.
 */
export function EditorSectionIndex({
  sections,
  issues,
  active,
  onJump,
}: EditorSectionIndexProps): React.ReactElement {
  const reveal = React.useContext(IssueRevealContext);
  const hideCounts = reveal !== undefined && !reveal.revealed;
  return (
    <nav
      aria-label="Editor sections"
      data-nav-column="editor-section-index"
      // shell-sticky-ok: shown from 1440px only, where <main> scrolls (offset 0)
      className="sticky top-4 hidden w-44 shrink-0 self-start min-[1440px]:block"
    >
      <ol className="space-y-1">
        {sections.map((section) => (
          <li key={section.id}>
            <button
              type="button"
              onClick={() => onJump(section.anchor)}
              aria-current={active === section.id ? "location" : undefined}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                "text-muted-foreground hover:bg-hover hover:text-foreground",
                focusRing,
                touchTargetHeight,
                active === section.id && "bg-hover font-medium text-foreground",
              )}
            >
              {section.title}
              {!hideCounts && (issues[section.id] ?? 0) > 0 && (
                <span className="rounded-md border border-border bg-card px-1.5 text-xs text-status-down-text">
                  {issues[section.id]}
                </span>
              )}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * The section index where there is no room for it beside the page: one
 * "Go to section" button with a menu. Shown below `md` (a phone).
 */
export function EditorSectionJump({
  sections,
  issues,
  onJump,
}: Omit<EditorSectionIndexProps, "active">): React.ReactElement {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="md:hidden">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="secondary" className="w-full justify-between">
            Go to section
            <ChevronDown className="h-4 w-4" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 p-1" onCloseAutoFocus={(event) => event.preventDefault()}>
          <MenuList ariaLabel="Sections" onClose={() => setOpen(false)}>
            {sections.map((section) => (
              <DropdownMenuItem key={section.id} onClick={() => onJump(section.anchor)}>
                {section.title}
                {(issues[section.id] ?? 0) > 0 ? ` (${issues[section.id]} to fix)` : ""}
              </DropdownMenuItem>
            ))}
          </MenuList>
        </PopoverContent>
      </Popover>
    </div>
  );
}

/**
 * The page body: the section index beside the editor column. The index is
 * hidden for an editor with fewer than three sections (`shouldShowSectionIndex`).
 */
export function EditorBody({
  index,
  children,
  className,
}: {
  /**
   * The page's sections (`useEditorSections(...).indexProps`). Required: every
   * full-page editor shows the same section sidebar, so no editor can drift
   * to a bare column of cards.
   */
  index: EditorSectionIndexProps;
  children: React.ReactNode;
  className?: string;
}): React.ReactElement {
  const [revealed, setRevealed] = React.useState(false);
  const gate = React.useMemo(() => ({ revealed, setRevealed }), [revealed]);
  return (
    <IssueRevealContext.Provider value={gate}>
      <div className={cn("flex gap-6", className)}>
        {shouldShowSectionIndex({ sectionCount: index.sections.length }) && (
          <EditorSectionIndex {...index} />
        )}
        <div className="min-w-0 max-w-4xl flex-1 space-y-4">{children}</div>
      </div>
    </IssueRevealContext.Provider>
  );
}

/** How far below the top of the scrolling area a section counts as the one being read. */
const ACTIVE_OFFSET_PX = 120;

/**
 * The section being read (scrollspy): the last visible section whose top has
 * scrolled above {@link ACTIVE_OFFSET_PX} (plus the pinned top bar on a phone).
 * What scrolls the page (the document below `md`, the shell's `<main>` from
 * `md` up) is resolved by the shared shell-scroll helper.
 */
export function useActiveSection(
  sections: ReadonlyArray<{ id: string; anchor: string }>,
): string | undefined {
  const [active, setActive] = React.useState<string>();
  const key = sections.map((section) => `${section.id}=${section.anchor}`).join(",");
  React.useEffect(() => {
    const entries = key
      .split(",")
      .filter((entry) => entry.length > 0)
      .map((entry) => {
        const [id = "", anchor = ""] = entry.split("=");
        return { id, anchor };
      });
    let frame = 0;
    const measure = () => {
      frame = 0;
      const elements = entries.flatMap(({ id, anchor }) => {
        const element = document.querySelector(`#${CSS.escape(anchor)}`);
        return element ? [{ id, element }] : [];
      });
      const tops = elements.map(({ id, element }) => ({ id, top: element.getBoundingClientRect().top }));
      const metrics = getShellScrollMetrics();
      const base = metrics.viewportTop + getShellStickyTopInset();
      setActive(
        activeSectionAt({
          tops,
          offset: base + ACTIVE_OFFSET_PX,
          atBottom: isShellAtBottom({ metrics }),
        }),
      );
    };
    const onScroll = () => {
      if (frame === 0) frame = requestAnimationFrame(measure);
    };
    measure();
    const unsubscribe = subscribeShellScroll({ onScroll });
    globalThis.addEventListener("resize", onScroll);
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      unsubscribe();
      globalThis.removeEventListener("resize", onScroll);
    };
  }, [key]);
  return active;
}

/**
 * Scroll an anchor into view and focus it (a section focuses its heading).
 * Returns whether the anchor was on the page.
 */
export function scrollToEditorAnchor({
  anchor,
  isSection,
}: {
  anchor: string;
  isSection: boolean;
}): boolean {
  if (isSection) {
    const section = document.querySelector<HTMLElement>(`#${CSS.escape(anchor)}`);
    section?.scrollIntoView({ block: "start", behavior: "smooth" });
    section
      ?.querySelector<HTMLElement>(`#${CSS.escape(`${anchor}-title`)}`)
      ?.focus({ preventScroll: true });
    return section !== null;
  }
  const element = findFieldElement({ id: anchor });
  if (!element) return false;
  focusField({
    element,
    block: anchorScrollBlock({
      elementHeight: element.getBoundingClientRect().height,
      viewportHeight: window.innerHeight,
    }),
    behavior: "smooth",
  });
  return true;
}

/** How long a jump waits for a field that its section is still putting on the page. */
const JUMP_WAIT_MS = 2000;

/**
 * The state of an editor page's sections: which are expanded, which is being
 * read, the blocker counts, and `jumpTo(anchor)` (expands the section that
 * holds the anchor, then scrolls to it once it is on screen).
 */
export function useEditorSections<Id extends string>({
  prefix,
  sections,
  issues = [],
  initialExpanded,
}: {
  /** Anchor prefix, unique per editor (e.g. "mt" for maintenance). */
  prefix: string;
  sections: ReadonlyArray<EditorSectionDef<Id>>;
  issues?: ReadonlyArray<EditorIssue<Id>>;
  /** Sections that start expanded; default: all, also those that appear later. */
  initialExpanded?: ReadonlyArray<Id>;
}) {
  // Only what differs from the start is kept, so that a section that appears
  // later (a type was chosen) starts like the others: open, unless the page
  // names the sections that do.
  const [startOpen] = React.useState(initialExpanded);
  const [toggled, setToggled] = React.useState<ReadonlyMap<Id, boolean>>(() => new Map());
  const [pendingJump, setPendingJump] = React.useState<{ anchor: string; seq: number }>();
  const anchored = React.useMemo(
    () =>
      sections.map((section) => ({
        ...section,
        anchor: editorSectionAnchor({ prefix, section: section.id }),
      })),
    [prefix, sections],
  );
  // A jump happens once per request. It must not run again because the sections
  // changed later: that would take the cursor away from someone who types.
  const anchoredRef = React.useRef(anchored);
  anchoredRef.current = anchored;
  React.useLayoutEffect(() => {
    if (!pendingJump) return;
    const { anchor } = pendingJump;
    const startedAt = performance.now();
    let frame = 0;
    // Look again until the field is there: a section can open before its form
    // has rendered.
    const attempt = () => {
      const landed = scrollToEditorAnchor({
        anchor,
        isSection: anchoredRef.current.some((section) => section.anchor === anchor),
      });
      if (!landed && performance.now() - startedAt < JUMP_WAIT_MS) frame = requestAnimationFrame(attempt);
    };
    frame = requestAnimationFrame(attempt);
    return () => cancelAnimationFrame(frame);
  }, [pendingJump]);

  const active = useActiveSection(anchored);
  const issueCounts = issueCountsBySection({ sections, issues });
  const anchorOf = React.useCallback(
    (id: Id) => editorSectionAnchor({ prefix, section: id }),
    [prefix],
  );
  const isExpanded = React.useCallback(
    (id: Id) => toggled.get(id) ?? startOpen?.includes(id) ?? true,
    [toggled, startOpen],
  );
  const setExpanded = React.useCallback(
    (id: Id, open: boolean) =>
      setToggled((current) => (current.get(id) === open ? current : new Map(current).set(id, open))),
    [],
  );
  const jumpTo = React.useCallback(
    (anchor: string) => {
      const section = sectionOfAnchor({ anchor, prefix, sections, issues });
      if (section) setExpanded(section, true);
      setPendingJump((previous) => ({ anchor, seq: (previous?.seq ?? 0) + 1 }));
    },
    [prefix, sections, issues, setExpanded],
  );
  const titleOf = (id: Id): string => {
    const title = sections.find((section) => section.id === id)?.title;
    if (title) return title;
    // A page bug: loud while developing, and never a blank page for a user.
    if (import.meta.env?.DEV) {
      throw new Error(`useEditorSections("${prefix}"): the section "${id}" has no title in \`sections\``);
    }
    return id;
  };

  return {
    active,
    issueCounts,
    anchorOf,
    isExpanded,
    setExpanded,
    jumpTo,
    /** Spread onto an `EditorSection` (collapsible). */
    sectionProps: (id: Id) => ({
      anchor: anchorOf(id),
      title: titleOf(id),
      collapsible: true,
      expanded: isExpanded(id),
      onExpandedChange: (open: boolean) => setExpanded(id, open),
      issueCount: issueCounts[id],
    }),
    /** Spread onto the `EditorSectionIndex`. */
    indexProps: {
      sections: anchored,
      issues: issueCounts,
      ...(active ? { active } : {}),
      onJump: jumpTo,
    },
  };
}

/**
 * Ctrl/Cmd+S runs `onSave` (capture phase, so a focused control does not also
 * act). One press is one save: a held key does not repeat it, and a press while
 * a save is still running does nothing, like the disabled Save button.
 */
export function useSaveShortcut({
  onSave,
  pending,
  enabled = true,
  settling = false,
}: {
  onSave: () => void;
  /** A save is running: the same value the {@link EditorSaveBar} gets. */
  pending: boolean;
  enabled?: boolean;
  /** Same as `settling` of {@link EditorSaveBar}. */
  settling?: boolean;
}): void {
  // Checked when the save runs, not when the key went down: a press can wait
  // for the validator while another save starts.
  const save = useAfterValidatorLoad(
    () => {
      if (!pending) onSave();
    },
    { hold: settling },
  );
  React.useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (!isSaveShortcut(event)) return;
      // Also for a repeated press, or the browser opens its own save dialog.
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) save();
    };
    globalThis.addEventListener("keydown", onKey, { capture: true });
    return () => globalThis.removeEventListener("keydown", onKey, { capture: true });
  }, [enabled, save]);
}

export interface EditorSaveBarProps {
  mode: "create" | "edit";
  /** What the save will do, one line each; the first shows, the rest behind "Show summary". */
  summary?: ReadonlyArray<string>;
  /** A secondary line under the summary (e.g. "Last test passed."). */
  detail?: string;
  /** A warning that replaces the summary line (e.g. "This check will not run..."). */
  warning?: string;
  /** Where the warning is solved: it becomes a link to that anchor. */
  warningAnchor?: string;
  issues: ReadonlyArray<EditorIssue>;
  dirty: boolean;
  pending: boolean;
  /**
   * A form of the page is still loading, so its problems are unknown. A save
   * pressed now waits until the form is there and has reported them.
   */
  settling?: boolean;
  /** Results of the last save (one per step), shown until the next save. */
  results?: ReadonlyArray<EditorSaveResult>;
  /** Why the caller cannot save at all (read-only), or undefined. */
  readOnlyReason?: string;
  /** The create-mode button label, e.g. "Schedule maintenance". */
  createLabel?: string;
  /**
   * Edit mode only: another step comes before or after the save (a review, a
   * code by mail), and the button says so: "Review changes". A plain save has
   * no label to choose, it always says "Save changes".
   */
  nextStepLabel?: string;
  /**
   * Create mode only: keep Save disabled ("No changes") until the form is
   * dirty. For a settings page that edits existing state through the create kit.
   */
  requireChanges?: boolean;
  onSave: () => void;
  /** Reset the draft to the saved values (shown while dirty). */
  onDiscard?: () => void;
  /** Leave the editor (e.g. back to the list). */
  onCancel?: () => void;
  onJump: (anchor: string) => void;
  /** Extra controls before the buttons (e.g. a test drawer toggle). */
  extra?: React.ReactNode;
  /**
   * The last button of a page whose saved draft goes live in a second step
   * (a status page): "Publish", after Save. The page renders its own button.
   */
  publish?: React.ReactNode;
  /** Stick this far above the bottom (e.g. an open drawer's height). */
  bottomOffset?: string;
  /** One row only: the summary moves behind its toggle. */
  compact?: boolean;
}

/**
 * The editor's sticky save bar: what the save will do, what blocks it (with
 * jump links), Discard / Cancel and the one Save. Save is never disabled for a
 * blocker: pressing it explains what to fix.
 */
export function EditorSaveBar({
  mode,
  summary = [],
  detail,
  warning,
  warningAnchor,
  issues,
  dirty,
  pending,
  settling = false,
  results = [],
  readOnlyReason,
  createLabel,
  nextStepLabel,
  requireChanges,
  onSave,
  onDiscard,
  onCancel,
  onJump,
  extra,
  publish,
  bottomOffset,
  compact = false,
}: EditorSaveBarProps): React.ReactElement {
  const [expanded, setExpanded] = React.useState(false);
  const barRef = useShellBottomBar();
  // Problems stay hidden until the first save attempt (the button or
  // Ctrl/Cmd+S, which pages handle themselves, so it is observed here without
  // being consumed): somebody who just started has done nothing wrong. The
  // attempt also leads to the first problem.
  const [attempted, setAttempted] = React.useState(false);
  const firstIssue = React.useRef<string | undefined>(undefined);
  firstIssue.current = issues[0]?.anchor;
  const jump = React.useRef(onJump);
  jump.current = onJump;
  const showProblems = () => {
    // A save that nothing blocks starts the next step of a wizard quietly.
    setAttempted(firstIssue.current !== undefined);
    if (firstIssue.current !== undefined) jump.current(firstIssue.current);
  };
  const attempt = useAfterValidatorLoad(showProblems, { hold: settling });
  const save = useAfterValidatorLoad(() => {
    onSave();
    showProblems();
  }, { hold: settling });
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isSaveShortcut(event)) attempt();
    };
    globalThis.addEventListener("keydown", onKey, { capture: true });
    return () => globalThis.removeEventListener("keydown", onKey, { capture: true });
  }, [attempt]);
  // Saved or discarded: the next edit starts quietly again.
  const wasDirty = React.useRef(dirty);
  React.useEffect(() => {
    if (wasDirty.current && !dirty) setAttempted(false);
    wasDirty.current = dirty;
  }, [dirty]);
  const showIssues = attempted;
  const revealGate = React.useContext(IssueRevealContext);
  const publishRevealed = revealGate?.setRevealed;
  React.useEffect(() => {
    publishRevealed?.(showIssues);
  }, [publishRevealed, showIssues]);
  const summaryId = React.useId();
  // A long line is shortened at a word and opens in full; what is shown is
  // never cut by the width of the screen.
  const shortSummary = summary[0] && shortenAtWord({ text: summary[0], max: 110 });
  const failed = results.filter((result) => !result.ok);
  const button = editorSaveState({
    mode,
    dirty,
    failedCount: failed.length,
    ...(createLabel ? { createLabel } : {}),
    ...(nextStepLabel ? { nextStepLabel } : {}),
    ...(requireChanges ? { requireChanges } : {}),
  });
  return (
    <div
      ref={barRef}
      className={cn(
        "@container sticky bottom-0 z-10 mt-6 rounded-t-lg border border-border bg-card px-3 sm:px-4",
        // The bottom padding extends by the safe-area inset (0 on desktop) so
        // the actions clear the system gesture bar.
        compact
          ? "pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]"
          : "pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]",
      )}
      style={bottomOffset ? { bottom: bottomOffset } : undefined}
    >
      {results.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Save results">
          {results.map((result) => (
            <li
              key={result.key}
              className={cn(
                "flex items-center gap-1",
                result.ok ? "text-muted-foreground" : "text-status-down-text",
              )}
            >
              {result.ok ? <Check className="h-3.5 w-3.5" aria-hidden /> : <X className="h-3.5 w-3.5" aria-hidden />}
              {result.label}: {result.ok ? "saved" : (result.message ?? "not saved")}
            </li>
          ))}
        </ul>
      )}
      {showIssues && issues.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" role="status">
          <span className="flex items-center gap-1 font-medium text-status-down-text">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
            Fix before saving:
          </span>
          {issues.map((issue) => (
            <button
              key={`${issue.anchor}:${issue.message}`}
              type="button"
              className={cn(
                "rounded-sm text-status-down-text underline underline-offset-2 hover:no-underline",
                focusRing,
                touchTarget,
              )}
              onClick={() => onJump(issue.anchor)}
            >
              {withoutFullStop({ text: issue.message })}
            </button>
          ))}
        </div>
      )}
      {expanded && (
        <ul id={summaryId} className="mb-2 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
          {summary.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 sm:gap-3">
        {/* Full-width row on a phone (buttons wrap below it); a flexible column from `sm`.
            With a publish button there are up to four, so the BAR has to be wide. */}
        <div
          className={cn(
            "min-w-0 basis-full text-sm",
            publish ? "@[48rem]:flex-1 @[48rem]:basis-0" : "sm:flex-1 sm:basis-0",
          )}
        >
          {warning ? (
            <p className={cn("text-warning", compact && "truncate")}>
              {warningAnchor ? (
                <button
                  type="button"
                  className={cn(
                    "rounded-sm text-left underline underline-offset-2 hover:no-underline",
                    focusRing,
                    touchTarget,
                  )}
                  onClick={() => onJump(warningAnchor)}
                >
                  {warning}
                </button>
              ) : (
                warning
              )}
            </p>
          ) : (
            !expanded &&
            summary[0] && (
              <p
                className={cn("text-muted-foreground", compact && "truncate")}
                title={summary[0]}
              >
                {shortSummary}
              </p>
            )
          )}
          {detail && !compact && <p className="text-xs text-muted-foreground">{detail}</p>}
          {(summary.length > 1 || shortSummary !== summary[0]) && !compact && (
            <button
              type="button"
              className={cn(
                "rounded-sm text-xs text-muted-foreground underline underline-offset-2",
                focusRing,
                touchTarget,
              )}
              aria-expanded={expanded}
              aria-controls={summaryId}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? "Hide summary" : "Show summary"}
            </button>
          )}
        </div>
        {extra}
        {readOnlyReason && <span className="text-xs text-muted-foreground max-sm:basis-full">{readOnlyReason}</span>}
        {onCancel && (
          <CancelButton onClick={onCancel} disabled={pending} />
        )}
        {dirty && onDiscard && (
          // On a phone the short word: Cancel, Discard and Save share one row.
          <Button variant="ghost" onClick={onDiscard} disabled={pending} className="max-sm:px-2">
            <RotateCcw className="h-4 w-4 max-sm:hidden" aria-hidden />
            <span>
              Discard<span className="max-sm:sr-only"> changes</span>
            </span>
          </Button>
        )}
        <Button
          onClick={save}
          onPointerDown={steadyPress}
          // Grows into the free space of the row, and never gets narrower than its label.
          className="max-sm:shrink-0 max-sm:grow"
          disabled={pending || readOnlyReason !== undefined || !button.enabled}
          title={button.enabled ? "Ctrl or Cmd + S" : "Nothing changed since the last save"}
        >
          {pending ? "Saving..." : button.label}
        </Button>
        {publish}
      </div>
    </div>
  );
}
