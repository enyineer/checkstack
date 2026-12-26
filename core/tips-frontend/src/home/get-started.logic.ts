import { z } from "zod";

/** Steps Home lists. */
export const GET_STARTED_MAX_STEPS = 5;

/** The first week of an account always shows the section (until dismissed). */
export const FIRST_WEEK_MS = 7 * 24 * 60 * 60_000;

/**
 * The first step only people who can create systems see (catalog contributes
 * it to the First steps chapter). Without it, a person with no team has no way
 * to get anything on Home on their own.
 */
export const ADD_SYSTEM_STEP_ID = "add-system";

/** One step as the section lists it. */
export interface GetStartedStep {
  id: string;
  title: string;
  /** Deep link; undefined for a step with nothing to open. */
  href: string | undefined;
  /** Detected done state; undefined when the step cannot be detected. */
  done: boolean | undefined;
  /**
   * The step can be detected, but the answer is not there: loading, or the read
   * failed. The list stays away until it is, so nobody is told to do again what
   * they did long ago.
   */
  unknown?: boolean;
}

export interface GetStartedView {
  visible: boolean;
  steps: GetStartedStep[];
  doneCount: number;
  total: number;
  /** "2/5". */
  progress: string;
  /** The person has no team and cannot add systems: they need an admin. */
  askAdmin: boolean;
}

const HIDDEN: GetStartedView = {
  visible: false,
  steps: [],
  doneCount: 0,
  total: 0,
  progress: "0/0",
  askAdmin: false,
};

/** The account creation time from a session user, when the session carries one. */
export function accountCreatedAt({ user }: { user: unknown }): Date | undefined {
  const parsed = z
    .object({ createdAt: z.coerce.date() })
    .safeParse(user);
  return parsed.success && !Number.isNaN(parsed.data.createdAt.getTime())
    ? parsed.data.createdAt
    : undefined;
}

/** The step's deep link: its page, else its action's target. */
export function stepHref({
  routeHref,
  actionHref,
}: {
  routeHref: string | undefined;
  actionHref: string | undefined;
}): string | undefined {
  return routeHref ?? actionHref;
}

/**
 * What the Get started section shows, for ONE person.
 *
 * `steps` are already the steps this person may do (the tour hides the rest by
 * their access). The section shows when it is dismissed-not AND the person is
 * new (first week) or still has a step they can finish or has no team to start
 * from, and it hides once every step is done: a finished checklist is noise.
 * Only steps whose done state is detected count as unfinished, so a step that
 * cannot be detected never keeps the section open on its own.
 */
export function getStartedView({
  steps,
  accountCreatedAt: createdAt,
  now,
  dismissed,
  teamCount,
  max = GET_STARTED_MAX_STEPS,
}: {
  steps: readonly GetStartedStep[];
  accountCreatedAt: Date | undefined;
  now: Date;
  dismissed: boolean;
  /** How many teams the person is in. */
  teamCount: number;
  max?: number;
}): GetStartedView {
  if (dismissed) return HIDDEN;
  const canAddSystems = steps.some((step) => step.id === ADD_SYSTEM_STEP_ID);
  const askAdmin = teamCount === 0 && !canAddSystems;
  const shown = steps.slice(0, max);
  if (shown.some((step) => step.unknown)) return HIDDEN;
  const doneCount = shown.filter((step) => step.done === true).length;
  const allDone = shown.length > 0 && doneCount === shown.length;
  const hasOpenStep = shown.some((step) => step.done === false);
  const firstWeek =
    createdAt !== undefined && now.getTime() - createdAt.getTime() < FIRST_WEEK_MS;
  const nothingToShow = shown.length === 0 && !askAdmin;
  const visible =
    !nothingToShow && !allDone && (firstWeek || hasOpenStep || askAdmin);
  if (!visible) return HIDDEN;
  return {
    visible,
    steps: shown,
    doneCount,
    total: shown.length,
    progress: `${doneCount}/${shown.length}`,
    askAdmin,
  };
}
