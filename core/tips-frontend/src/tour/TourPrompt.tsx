import { resolveText } from "@checkstack/common";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useApi } from "@checkstack/frontend-api";
import { authApiRef } from "@checkstack/auth-frontend/api";
import {
  TOUR_PANEL_ID,
  TOUR_PANEL_PARAM,
  chapterPromise,
} from "@checkstack/tips-common";
import { TourPromptView } from "./TourPromptView";
import { useAnyModalOpen } from "@checkstack/ui";
import { baselineTakenThisSession } from "./tour-session";
import { useTourActions } from "./useTourActions";
import { useTourModel } from "./useTourModel";

/**
 * Bottom-right on wide screens; on phones it sits under the app header
 * instead, because the bottom is where pages keep their sticky action bars
 * (the health-check editor's Test / Discard / Save could not be pressed under
 * it, final UX critique M19).
 */
export const TOUR_PROMPT_POSITION = "fixed z-40 inset-x-4 top-16 sm:inset-x-auto sm:top-auto sm:bottom-4 sm:right-4";

const SESSION_KEY = "checkstack.tour.prompted";

function claimSessionPrompt({ userId }: { userId: string }): boolean {
  try {
    if (globalThis.sessionStorage.getItem(SESSION_KEY) === userId) return false;
    globalThis.sessionStorage.setItem(SESSION_KEY, userId);
    return true;
  } catch {
    // Storage blocked: prompt once per page load instead.
    return true;
  }
}

/**
 * The "new for you" prompt: at most once per browser session, batching every
 * chapter that became usable (a new feature, or a team or role change), has
 * been rewritten, or came back from a snooze. It stays quiet before the welcome
 * card was answered and while the tour panel is open.
 */
export function TourPrompt(): React.ReactElement | null {
  const model = useTourModel();
  const actions = useTourActions({ model });
  const authApi = useApi(authApiRef);
  const userId = authApi.useSession().data?.user?.id;
  const [params] = useSearchParams();
  const [closed, setClosed] = useState(false);
  const [claimed, setClaimed] = useState(false);

  const items = useMemo(
    () =>
      model.newItems.flatMap((item) => {
        const entry = model.usable.find(
          (candidate) => candidate.chapter.id === item.chapterId,
        );
        return entry
          ? [
              {
                chapterId: item.chapterId,
                title: resolveText(entry.chapter.title),
                promise: chapterPromise({
                  chapter: entry.chapter,
                  level: entry.level,
                }),
                reason: item.reason,
              },
            ]
          : [];
      }),
    [model.newItems, model.usable],
  );

  const panelOpen = params.get(TOUR_PANEL_PARAM) === TOUR_PANEL_ID;
  // A modal (a dialog, the command palette, the first-run consent) owns the
  // screen: the prompt waits instead of floating above its backdrop.
  const modalOpen = useAnyModalOpen();
  const wants =
    model.ready &&
    userId !== undefined &&
    items.length > 0 &&
    !closed &&
    !baselineTakenThisSession();
  useEffect(() => {
    if (wants && !claimed && userId) {
      if (claimSessionPrompt({ userId })) setClaimed(true);
      else setClosed(true);
    }
  }, [wants, claimed, userId]);

  // Keep the stored access fingerprint current once nothing is waiting, so a
  // later team or role change is detected against what the person last saw.
  const syncedRef = useRef<string | undefined>(undefined);
  const { takeBaseline } = actions;
  useEffect(() => {
    if (
      model.ready &&
      model.baselineTaken &&
      model.accessChanged &&
      model.newItems.length === 0 &&
      syncedRef.current !== model.fingerprint
    ) {
      syncedRef.current = model.fingerprint;
      takeBaseline();
    }
  }, [model, takeBaseline]);

  if (!wants || panelOpen || !claimed || modalOpen) return null;
  return (
    <div className={TOUR_PROMPT_POSITION}>
      <TourPromptView
        items={items}
        onShow={({ chapterId }) => actions.open({ chapterId })}
        onLater={actions.later}
        onNeverAgain={actions.mute}
        onDismiss={() => {
          for (const item of items) actions.later({ chapterId: item.chapterId });
          setClosed(true);
        }}
      />
    </div>
  );
}
