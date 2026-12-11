import React from "react";
import { Badge, Button, cn } from "@checkstack/ui";
import { ChevronDown, ChevronUp } from "lucide-react";
import {
  EDITOR_SECTIONS,
  SECTION_TITLES,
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
        <h2 id={`${sectionAnchor(id)}-title`} className="text-base font-semibold">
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

/** The sticky index of the page's sections, with each section's blocker count. */
export function SectionIndex({
  visible,
  issues,
  onJump,
}: {
  visible: ReadonlyArray<EditorSectionId>;
  issues: Readonly<Record<EditorSectionId, number>>;
  onJump: (section: EditorSectionId) => void;
}): React.ReactElement {
  return (
    <nav aria-label="Editor sections" className="sticky top-4 hidden w-44 shrink-0 self-start xl:block">
      <ol className="space-y-1">
        {EDITOR_SECTIONS.filter((section) => visible.includes(section)).map((section) => (
          <li key={section}>
            <button
              type="button"
              onClick={() => onJump(section)}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                "text-muted-foreground hover:bg-hover hover:text-foreground",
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
