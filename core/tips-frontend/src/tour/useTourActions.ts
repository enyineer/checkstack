import { useCallback, useMemo } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  TipsApi,
  TOUR_WELCOME_TIP_LOCAL_ID,
  pluginMetadata,
} from "@checkstack/tips-common";
import { useTipState } from "../hooks/useTipState";
import type { TourModel } from "./useTourModel";
import { useOpenTour } from "./useOpenTour";
import { markBaselineTakenThisSession } from "./tour-session";

export interface TourActions {
  /**
   * Open the panel (overview, or at a chapter) and remember the chapter as
   * seen. Answers the welcome card unless `keepWelcome` (its own "Show me"
   * buttons: only "Not now" puts the card away).
   */
  open: (options?: { chapterId?: string; keepWelcome?: boolean }) => void;
  /** Mark a chapter finished. */
  done: (props: { chapterId: string }) => void;
  /** Snooze a prompt for a few days. */
  later: (props: { chapterId: string }) => void;
  /** Never prompt for this chapter again (an ordinary tip dismissal). */
  mute: (props: { chapterId: string }) => void;
  /** Take the welcome baseline: only later changes count as new. */
  takeBaseline: () => void;
  /** "Not now" on the welcome card: baseline plus dismissal. */
  dismissWelcome: () => void;
  /** Restart the whole tour. */
  reset: () => void;
}

/** What a person can do with the tour; every call is scoped to themselves. */
export function useTourActions({ model }: { model: TourModel }): TourActions {
  const tipsClient = usePluginClient(TipsApi);
  const { mutate: markChapter } = tipsClient.markChapter.useMutation();
  const { mutate: recordBaseline } = tipsClient.recordBaseline.useMutation();
  const { mutate: resetTour } = tipsClient.resetTour.useMutation();
  const welcome = useTipState({
    plugin: pluginMetadata,
    id: TOUR_WELCOME_TIP_LOCAL_ID,
  });
  const openTour = useOpenTour();

  const { usable, fingerprint } = model;
  const levelById = useMemo(
    () => new Map(usable.map((entry) => [entry.chapter.id, entry.level])),
    [usable],
  );

  const takeBaseline = useCallback(() => {
    markBaselineTakenThisSession();
    recordBaseline({
      fingerprint,
      usable: usable.map((entry) => ({
        chapterId: entry.chapter.id,
        level: entry.level,
      })),
    });
  }, [recordBaseline, fingerprint, usable]);

  const open = useCallback(
    (options?: { chapterId?: string; keepWelcome?: boolean }) => {
      openTour(options);
      const chapterId = options?.chapterId;
      const level = chapterId ? levelById.get(chapterId) : undefined;
      if (chapterId && level) {
        markChapter({ chapterId, action: "seen", level });
      }
      // Looking at the tour answers the welcome card (except its own
      // "Show me" buttons, so one look does not put the card away for good).
      if (!model.baselineTaken && !options?.keepWelcome) takeBaseline();
    },
    [openTour, levelById, markChapter, model.baselineTaken, takeBaseline],
  );

  return {
    open,
    done: ({ chapterId }) =>
      markChapter({ chapterId, action: "done", level: levelById.get(chapterId) }),
    later: ({ chapterId }) => markChapter({ chapterId, action: "later" }),
    mute: ({ chapterId }) => markChapter({ chapterId, action: "mute" }),
    takeBaseline,
    dismissWelcome: () => {
      takeBaseline();
      welcome.dismiss();
    },
    reset: () => resetTour({}),
  };
}
