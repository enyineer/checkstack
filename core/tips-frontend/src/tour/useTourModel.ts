import { useMemo } from "react";
import { readyData, useApi, usePluginClient } from "@checkstack/frontend-api";
import { authApiRef } from "@checkstack/auth-frontend/api";
import { AuthApi } from "@checkstack/auth-common";
import {
  TipsApi,
  TOUR_WELCOME_TIP_LOCAL_ID,
  accessFingerprint,
  chapterRoutes,
  computeNewForYou,
  highestUsableLevel,
  qualifyTipId,
  pluginMetadata,
  tourMuteTipLocalId,
  type NewForYouItem,
  type TourChapterDef,
  type TourLevelVerdicts,
  type TourProgress,
  type UsableChapter,
} from "@checkstack/tips-common";
import { useTourContributions } from "./useTourContributions";
import {
  chapterReachable,
  levelVerdictOf,
  routeVerdictKey,
  stepDoneKey,
  stepVerdictKey,
  useVerdicts,
  visibleSteps,
} from "./verdict-store";

export interface TourModel {
  /** Signed in at all (the tour is for signed-in people). */
  authenticated: boolean;
  /** Everything needed to decide is loaded. */
  ready: boolean;
  chapters: TourChapterDef[];
  /** Chapters this person can use, each at its highest usable level. */
  usable: UsableChapter[];
  /**
   * Usable chapters whose every visible step is detected as done (First steps
   * on an instance that already has systems, checks and channels). They stay in
   * the full list, marked done, but are not offered or prompted.
   */
  completed: ReadonlySet<string>;
  progress: ReadonlyMap<string, TourProgress>;
  /** The welcome card was answered. */
  baselineTaken: boolean;
  welcomeDismissed: boolean;
  muted: ReadonlySet<string>;
  /** Chapters worth a prompt now. */
  newItems: NewForYouItem[];
  /** Hash of teams, team-role reach and usable chapters right now. */
  fingerprint: string;
  /** The stored fingerprint differs: teams, roles or chapters changed. */
  accessChanged: boolean;
}

const EMPTY_PROGRESS: ReadonlyMap<string, TourProgress> = new Map();
const EMPTY_SET: ReadonlySet<string> = new Set();

const WELCOME_TIP_ID = qualifyTipId({ plugin: pluginMetadata, id: TOUR_WELCOME_TIP_LOCAL_ID });

/**
 * The tour for the signed-in person, derived from: the chapters plugins
 * contributed, the team-aware access verdicts of their gates, and what the
 * server remembers (progress, baseline, dismissals). All server state is in
 * Postgres, so every device and pod gives the same answer.
 */
export function useTourModel(): TourModel {
  const authApi = useApi(authApiRef);
  const { data: session } = authApi.useSession();
  const authenticated = !!session?.user;
  const { chapters, stepDone } = useTourContributions();
  const verdicts = useVerdicts();

  const tipsClient = usePluginClient(TipsApi);
  const authClient = usePluginClient(AuthApi);
  const tourQuery = tipsClient.getMyTour.useGatedQuery(undefined, {
    enabled: authenticated,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const dismissedQuery = tipsClient.listDismissed.useGatedQuery(undefined, {
    enabled: authenticated,
    staleTime: Number.POSITIVE_INFINITY,
  });
  // Team membership and what team roles reach, for the fingerprint. Same
  // queries the access gates use, so React Query dedupes them.
  const teamsQuery = authClient.getMyTeams.useGatedQuery(undefined, {
    enabled: authenticated,
    staleTime: 60_000,
  });
  // Every level in ONE request (it used to be three, UX re-check M13).
  const accessibleTypes = authClient.myAccessibleTypes.useGatedQuery(
    { actions: ["read", "operate", "manage"] },
    { enabled: authenticated, staleTime: 60_000 },
  );

  const usable = useMemo<UsableChapter[]>(() => {
    const result: UsableChapter[] = [];
    for (const chapter of chapters) {
      if (!chapterReachable({ chapter, verdicts }).allowed) continue;
      const levelVerdicts: TourLevelVerdicts = {};
      for (const level of chapter.levels) {
        levelVerdicts[level.level] = levelVerdictOf({
          chapterId: chapter.id,
          level,
          verdicts,
        }).allowed;
      }
      const level = highestUsableLevel({ chapter, verdicts: levelVerdicts });
      if (level) result.push({ chapter, level });
    }
    return result;
  }, [chapters, verdicts]);

  const completed = useMemo(() => {
    const result = new Set<string>();
    for (const { chapter, level } of usable) {
      const steps = visibleSteps({ chapter, level, verdicts });
      const allDone =
        steps.length > 0 &&
        steps.every(
          (step) =>
            stepDone[`${chapter.id}/${step.id}`] !== undefined &&
            verdicts.get(stepDoneKey({ chapterId: chapter.id, stepId: step.id }))
              ?.allowed === true,
        );
      if (allDone) result.add(chapter.id);
    }
    return result;
  }, [usable, verdicts, stepDone]);

  const doneAnswered = useMemo(
    () =>
      usable.every(({ chapter, level }) =>
        visibleSteps({ chapter, level, verdicts }).every((step) => {
          if (!stepDone[`${chapter.id}/${step.id}`]) return true;
          const answer = verdicts.get(
            stepDoneKey({ chapterId: chapter.id, stepId: step.id }),
          );
          return answer !== undefined && !answer.loading;
        }),
      ),
    [usable, verdicts, stepDone],
  );

  const allProbed = useMemo(
    () =>
      chapters.every((chapter) =>
        chapter.levels.every((level) => {
          const verdict = levelVerdictOf({
            chapterId: chapter.id,
            level,
            verdicts,
          });
          const stepsAnswered = level.steps.every((step) => {
            if (!step.gate) return true;
            const answer = verdicts.get(
              stepVerdictKey({
                chapterId: chapter.id,
                level: level.level,
                stepId: step.id,
              }),
            );
            return answer !== undefined && !answer.loading;
          });
          return stepsAnswered && (verdict.allowed || !verdict.loading);
        }) &&
        !chapterReachable({ chapter, verdicts }).loading &&
        chapterRoutes({ chapter }).every((route) => {
          const answer = verdicts.get(routeVerdictKey({ routeId: route.id }));
          return answer !== undefined && !answer.loading;
        }),
      ),
    [chapters, verdicts],
  );

  // The tour is withheld (`ready` false) until every read is ready, so these
  // neutral fallbacks never turn a failed read into an answer.
  const tour = readyData(tourQuery);
  const dismissedData = readyData(dismissedQuery);
  const teams = readyData(teamsQuery);
  const accessible = readyData(accessibleTypes);

  const progress = useMemo<ReadonlyMap<string, TourProgress>>(
    () =>
      tour
        ? new Map(tour.progress.map((row) => [row.chapterId, row]))
        : EMPTY_PROGRESS,
    [tour],
  );

  const { muted, welcomeDismissed } = useMemo(() => {
    const dismissed = new Set(
      dismissedData?.dismissed.map((entry) => entry.tipId),
    );
    const mutedIds = new Set<string>();
    for (const chapter of chapters) {
      const tipId = qualifyTipId({ plugin: pluginMetadata, id: tourMuteTipLocalId({ chapterId: chapter.id }) });
      if (dismissed.has(tipId)) mutedIds.add(chapter.id);
    }
    return {
      muted: mutedIds.size > 0 ? mutedIds : EMPTY_SET,
      welcomeDismissed: dismissed.has(WELCOME_TIP_ID),
    };
  }, [dismissedData, chapters]);

  const ready =
    authenticated &&
    chapters.length > 0 &&
    allProbed &&
    doneAnswered &&
    tour !== undefined &&
    dismissedData !== undefined &&
    teams !== undefined &&
    accessible !== undefined;

  const fingerprint = useMemo(
    () =>
      accessFingerprint({
        teamIds: teams?.teams.map((team) => team.id) ?? [],
        accessibleTypes: {
          read: accessible?.byAction?.read,
          operate: accessible?.byAction?.operate,
          manage: accessible?.byAction?.manage,
        },
        usable,
      }),
    [teams, accessible, usable],
  );

  const baselineTaken = tour?.baselineTaken ?? false;
  const newItems = useMemo(
    () =>
      ready
        ? computeNewForYou({
            usable: usable.filter(({ chapter }) => !completed.has(chapter.id)),
            progress,
            muted,
            baselineTaken,
            now: new Date(),
          })
        : [],
    [ready, usable, completed, progress, muted, baselineTaken],
  );

  return {
    authenticated,
    ready,
    chapters,
    usable,
    completed,
    progress,
    baselineTaken,
    welcomeDismissed,
    muted,
    newItems,
    fingerprint,
    accessChanged:
      baselineTaken &&
      tour?.fingerprint != null &&
      tour.fingerprint !== fingerprint,
  };
}
