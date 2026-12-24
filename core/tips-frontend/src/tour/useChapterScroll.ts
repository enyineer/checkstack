import { useLayoutEffect, useRef, type RefObject } from "react";
import { PANEL_SCROLL_ATTRIBUTE } from "@checkstack/frontend-api";

/** The heading a chapter starts with (`TourChapterShell`). */
export const CHAPTER_HEADING_ID = "tour-chapter-title";

/**
 * Where the panel's scroll area and the focus are when the view changes: a
 * chapter starts at its heading, and "All chapters" returns to the place in the
 * list the person left, on the chapter they opened. The list and a chapter
 * share one scroll area, which would otherwise keep the list's offset and show
 * a chapter from the middle.
 */
export function useChapterScroll({
  rootRef,
  chapterId,
}: {
  rootRef: RefObject<HTMLElement | null>;
  /** The chapter on screen; undefined while the list is. */
  chapterId: string | undefined;
}): { leaveList: (props: { chapterId: string }) => void } {
  const left = useRef<{ top: number; chapterId: string } | undefined>(undefined);
  const scroller = (): HTMLElement | null =>
    rootRef.current?.closest<HTMLElement>(`[${PANEL_SCROLL_ATTRIBUTE}]`) ?? null;

  useLayoutEffect(() => {
    const root = rootRef.current;
    const area = scroller();
    if (!root) return;
    if (chapterId !== undefined) {
      if (area) area.scrollTop = 0;
      root
        .querySelector<HTMLElement>(`#${CHAPTER_HEADING_ID}`)
        ?.focus({ preventScroll: true });
      return;
    }
    if (!left.current) return;
    if (area) area.scrollTop = left.current.top;
    root
      .querySelector<HTMLElement>(`[data-chapter-id="${left.current.chapterId}"]`)
      ?.focus({ preventScroll: true });
    // `rootRef` and the scroll area are looked up when the view changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the refs are stable; only a view change moves the scroll.
  }, [chapterId]);

  return {
    leaveList: ({ chapterId: id }) => {
      left.current = { top: scroller()?.scrollTop ?? 0, chapterId: id };
    },
  };
}
