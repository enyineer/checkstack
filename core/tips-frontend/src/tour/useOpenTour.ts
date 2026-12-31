import { useCallback } from "react";
import { useSearchParams } from "react-router";
import {
  TOUR_CHAPTER_PARAM,
  TOUR_PANEL_ID,
  TOUR_PANEL_PARAM,
} from "@checkstack/tips-common";

/**
 * Open the tour panel beside the current page, optionally at one chapter.
 * The shell keeps the open panel in the URL (`?panel=tour`), so a chapter link
 * from the assistant or a notification works the same way.
 */
export function useOpenTour(): (options?: { chapterId?: string }) => void {
  const [, setSearchParams] = useSearchParams();
  return useCallback(
    (options) => {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.set(TOUR_PANEL_PARAM, TOUR_PANEL_ID);
          if (options?.chapterId) {
            next.set(TOUR_CHAPTER_PARAM, options.chapterId);
          } else {
            next.delete(TOUR_CHAPTER_PARAM);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );
}
