import { ChevronLeft } from "lucide-react";
import { Badge, Button, cn, focusRing } from "@checkstack/ui";
import type { ChapterCardData } from "./view-types";

/** The chapter header and footer around its steps (`children`). */
export function TourChapterShell({
  chapter,
  doneCount,
  total,
  onBack,
  onMarkDone,
  children,
}: {
  chapter: ChapterCardData;
  /** Steps with done detection that are done; omit when none have it. */
  doneCount?: number;
  total: number;
  onBack: () => void;
  onMarkDone: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <section aria-labelledby="tour-chapter-title" className="flex min-w-0 flex-col gap-3 break-words p-3">
      <button
        type="button"
        onClick={onBack}
        className={cn(
          "inline-flex w-fit items-center gap-1 rounded text-xs text-link hover:underline",
          focusRing,
        )}
      >
        <ChevronLeft className="size-3.5" aria-hidden />
        All chapters
      </button>
      <header className="flex flex-col gap-1">
        <h3
          id="tour-chapter-title"
          tabIndex={-1}
          className="text-base font-bold text-foreground outline-none"
        >
          {chapter.title}
        </h3>
        <p className="text-sm text-muted-foreground">{chapter.promise}</p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {chapter.viewOnly && <Badge variant="outline">You can view</Badge>}
          {doneCount !== undefined && (
            <span className="text-xs text-muted-foreground">
              {doneCount} of {total} done
            </span>
          )}
        </div>
      </header>
      <ol className="flex flex-col gap-2">{children}</ol>
      <footer className="flex justify-end border-t border-border pt-3">
        {chapter.state === "done" ? (
          <span className="text-xs text-muted-foreground">Chapter done</span>
        ) : (
          <Button size="sm" variant="secondary" onClick={onMarkDone}>
            Mark chapter done
          </Button>
        )}
      </footer>
    </section>
  );
}
