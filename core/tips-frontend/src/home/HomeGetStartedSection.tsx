import React, { useMemo } from "react";
import {
  readyData,
  useApi,
  usePluginClient,
  type HomeSectionContext,
} from "@checkstack/frontend-api";
import { authApiRef } from "@checkstack/auth-frontend/api";
import { AuthApi } from "@checkstack/auth-common";
import { resolveRoute, resolveText } from "@checkstack/common";
import { FIRST_STEPS_CHAPTER_ID, pluginMetadata } from "@checkstack/tips-common";
import { useTipState } from "../hooks/useTipState";
import { useTourModel } from "../tour/useTourModel";
import { stepDoneKey, useVerdicts, visibleSteps } from "../tour/verdict-store";
import {
  accountCreatedAt,
  getStartedView,
  stepHref,
  type GetStartedStep,
} from "./get-started.logic";
import { HomeGetStartedView } from "./HomeGetStartedView";
import { useTourActions } from "../tour/useTourActions";

/** The "Not now" dismissal, an ordinary tip dismissal (server side, per user). */
const DISMISS_TIP_ID = "home-get-started";

/**
 * Home's "Get started" section (lower band): the First steps chapter of the
 * tour as a short checklist on Home, only the steps THIS person may do, each
 * a deep link, with progress ("2/5"). It shows during the first week of the
 * account, while a detectable step is still open, or when the person has no
 * team and cannot add systems (then it says to ask an admin). "Not now"
 * dismisses it for good. Renders nothing while the tour is loading.
 */
/**
 * Whether Home's Get started checklist is showing, and what it shows. Shared
 * with the welcome card, which steps aside while the checklist is up so Home
 * carries ONE onboarding block with ONE dismiss.
 */
export function useGetStartedState(): {
  ready: boolean;
  view: ReturnType<typeof getStartedView>;
  dismiss: () => void;
} {
  const model = useTourModel();
  const verdicts = useVerdicts();
  const tip = useTipState({ plugin: pluginMetadata, id: DISMISS_TIP_ID });
  const authApi = useApi(authApiRef);
  const { data: session } = authApi.useSession();
  const authClient = usePluginClient(AuthApi);
  // The same read the tour's access fingerprint makes (deduplicated).
  const teams = readyData(
    authClient.getMyTeams.useGatedQuery(undefined, {
      enabled: !!session?.user,
      staleTime: 60_000,
    }),
  );

  const entry = model.usable.find(
    (candidate) => candidate.chapter.id === FIRST_STEPS_CHAPTER_ID,
  );
  const steps = useMemo<GetStartedStep[]>(() => {
    if (!entry) return [];
    return visibleSteps({ chapter: entry.chapter, level: entry.level, verdicts }).map(
      (step) => {
        const done = verdicts.get(
          stepDoneKey({ chapterId: entry.chapter.id, stepId: step.id }),
        );
        return {
          id: step.id,
          title: resolveText(step.title),
          href: stepHref({
            routeHref: step.route ? resolveRoute(step.route) : undefined,
            // The action's own gate is the step's gate, already applied above.
            actionHref: step.action?.gate === step.gate ? step.action?.href : undefined,
          }),
          done: done && !done.loading ? done.allowed : undefined,
          unknown: done?.loading ?? false,
        };
      },
    );
  }, [entry, verdicts]);

  const view = useMemo(
    () =>
      getStartedView({
        steps,
        accountCreatedAt: accountCreatedAt({ user: session?.user }),
        now: new Date(),
        dismissed: tip.isDismissed,
        teamCount: teams?.teams.length ?? 0,
      }),
    [steps, session?.user, tip.isDismissed, teams],
  );

  // Not signed in, still loading or failed (no answer is no checklist): never
  // a checklist that may be wrong. A guest has no tour.
  const ready =
    model.ready &&
    !tip.isLoading &&
    teams !== undefined &&
    steps.every((step) => !step.unknown);

  return { ready, view, dismiss: tip.dismiss };
}

export const HomeGetStartedSection: React.FC<HomeSectionContext> = ({
  collapsed,
  setCollapsed,
}) => {
  const { ready, view, dismiss } = useGetStartedState();
  const model = useTourModel();
  const actions = useTourActions({ model });
  if (!ready || !view.visible) return null;

  return (
    <HomeGetStartedView
      view={view}
      collapsed={collapsed}
      onCollapsedChange={setCollapsed}
      onDismiss={dismiss}
      onTakeTour={() => actions.open()}
    />
  );
};
