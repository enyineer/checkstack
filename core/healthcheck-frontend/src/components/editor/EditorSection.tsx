import React from "react";
import { Badge, Button, cn } from "@checkstack/ui";
import { ChevronDown, ChevronUp } from "lucide-react";
import {
  EDITOR_SECTIONS,
  SECTION_TITLES,
  activeSectionAt,
  sectionAnchor,
  type EditorSectionId,
} from "./editor-sections.logic";

export interface EditorSectionProps {
  id: EditorSectionId;
  /** Expanded: the full content. Collapsed: the one-line summary and "Edit". */
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  /** One line describing the section's current values (collapsed view). */
  summary: React.ReactNode;
  /** Save blockers in this section. */
  issueCount: number;
  /** Section header actions (shown when expanded). */
  actions?: React.ReactNode;
  /** Offer Collapse / Edit (false while the section is all there is, e.g. before a type is picked). */
  collapsible?: boolean;
  children: React.ReactNode;
}

/**
 * One section of the editor page. Progressive disclosure: a collapsed
 * section shows a one-line summary with "Edit"; the page decides which
 * sections start expanded (`initialExpandedSections`).
 */
export function EditorSection({
  id,
  expanded,
  onExpandedChange,
  summary,
  issueCount,
  actions,
  collapsible = true,
  children,
}: EditorSectionProps): React.ReactElement {
  const contentId = `${sectionAnchor(id)}-content`;
  return (
    <section
      id={sectionAnchor(id)}
      aria-labelledby={`${sectionAnchor(id)}-title`}
      className="scroll-mt-20 rounded-lg border border-border bg-card"
    >
      <header className="flex flex-wrap items-center gap-3 px-5 py-4">
        {/* Focusable (not tabbable): a deep link or the section index moves focus here. */}
        <h2 id={`${sectionAnchor(id)}-title`} tabIndex={-1} className="text-base font-semibold outline-none">
          {SECTION_TITLES[id]}
        </h2>
        {issueCount > 0 && (
          <Badge variant="destructive">
            {issueCount} to fix
          </Badge>
        )}
        {!expanded && <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{summary}</p>}
        <div className="ml-auto flex items-center gap-2">
          {expanded && actions}
          {collapsible && (
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={expanded}
            aria-controls={contentId}
            onClick={() => onExpandedChange(!expanded)}
          >
            {expanded ? (
              <>
                <ChevronUp className="mr-1 h-4 w-4" aria-hidden />
                Collapse
              </>
            ) : (
              <>
                <ChevronDown className="mr-1 h-4 w-4" aria-hidden />
                Edit
              </>
            )}
          </Button>
          )}
        </div>
      </header>
      {/* Collapsed content stays MOUNTED (hidden): plugin sections hold
          unsaved parts that must survive until Save (see slots.tsx). */}
      <div id={contentId} hidden={!expanded} className="space-y-6 border-t border-border px-5 py-5">
        {children}
      </div>
    </section>
  );
}

function scrollParentOf(element: Element): HTMLElement | undefined {
  let parent = element.parentElement;
  while (parent) {
    const { overflowY } = getComputedStyle(parent);
    if (overflowY === "auto" || overflowY === "scroll") return parent;
    parent = parent.parentElement;
  }
  return undefined;
}

/** How far below the top of the scrolling area a section counts as the one being read. */
const ACTIVE_OFFSET_PX = 120;

/**
 * The section being read (scrollspy): the last visible section whose top
 * has scrolled above {@link ACTIVE_OFFSET_PX}. The page scrolls inside the
 * app's `<main>`, so the listener is on the document in the capture phase.
 */
export function useActiveSection(visible: ReadonlyArray<EditorSectionId>): EditorSectionId | undefined {
  const [active, setActive] = React.useState<EditorSectionId>();
  const key = visible.join(",");
  React.useEffect(() => {
    const known = new Set<string>(EDITOR_SECTIONS);
    const sections = key.split(",").filter((id): id is EditorSectionId => known.has(id));
    let frame = 0;
    const measure = () => {
      frame = 0;
      const elements = sections.flatMap((id) => {
        const element = document.querySelector(`#${CSS.escape(sectionAnchor(id))}`);
        return element ? [{ id, element }] : [];
      });
      const tops = elements.map(({ id, element }) => ({ id, top: element.getBoundingClientRect().top }));
      const scroller = elements[0] ? scrollParentOf(elements[0].element) : undefined;
      const atBottom = scroller ? scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2 : false;
      // Tops are viewport-relative; the page scrolls inside `<main>`, below the app header.
      const base = scroller ? scroller.getBoundingClientRect().top : 0;
      setActive(activeSectionAt({ tops, offset: base + ACTIVE_OFFSET_PX, atBottom }));
    };
    const onScroll = () => {
      if (frame === 0) frame = requestAnimationFrame(measure);
    };
    measure();
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    globalThis.addEventListener("resize", onScroll);
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      document.removeEventListener("scroll", onScroll, { capture: true });
      globalThis.removeEventListener("resize", onScroll);
    };
  }, [key]);
  return active;
}

/**
 * The sticky index of the page's sections, with each section's blocker
 * count and the section being read marked. Shown from 1440px: narrower, the
 * editor column needs the room.
 */
export function SectionIndex({
  visible,
  issues,
  active,
  onJump,
}: {
  visible: ReadonlyArray<EditorSectionId>;
  issues: Readonly<Record<EditorSectionId, number>>;
  /** The section being read (`useActiveSection`). */
  active?: EditorSectionId;
  onJump: (section: EditorSectionId) => void;
}): React.ReactElement {
  return (
    <nav aria-label="Editor sections" className="sticky top-4 hidden w-44 shrink-0 self-start min-[1440px]:block">
      <ol className="space-y-1">
        {EDITOR_SECTIONS.filter((section) => visible.includes(section)).map((section) => (
          <li key={section}>
            <button
              type="button"
              onClick={() => onJump(section)}
              aria-current={active === section ? "location" : undefined}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                "text-muted-foreground hover:bg-hover hover:text-foreground",
                active === section && "bg-hover font-medium text-foreground",
              )}
            >
              {SECTION_TITLES[section]}
              {issues[section] > 0 && (
                <span className="rounded-md border border-border bg-card px-1.5 text-xs text-status-down-text">
                  {issues[section]}
                </span>
              )}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
