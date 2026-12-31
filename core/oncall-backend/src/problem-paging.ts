import { extractErrorMessage } from "@checkstack/common";
import type { ActiveProblem } from "@checkstack/problems-common";
import {
  decideProblemAlert,
  type PolicyAlertFilter,
  type ProblemAlertCause,
} from "@checkstack/oncall-common";
import type { PagingService, ResolvedOnCall } from "./paging-service";
import type { PageStore } from "./page-store";
import { coversOccurrence } from "./paging-service";

/** Only problems that became visible within this time are still paged for. */
export const PAGE_PROBLEMS_SINCE_MS = 24 * 3_600_000;
/** A problem nothing was heard of for this long may be over already. */
const REPORTED_WITHIN_MS = 3_600_000;
/** The event of the problem has this long to open the page itself. */
const EVENT_GRACE_MS = 60_000;

type SetResponder = (args: {
  problemId: string;
  userId: string | null;
  onlyIfUnset: boolean;
}) => Promise<void>;

/**
 * Whether a person chose who handles the problem since it last started, and it
 * did not get worse after that: nobody needs to be alerted out of nowhere.
 */
export function handledByPerson({
  problem: { takenAt, noticedAt, escalatedAt },
}: {
  problem: Pick<ActiveProblem, "takenAt" | "noticedAt" | "escalatedAt">;
}): boolean {
  if (takenAt === null || takenAt < noticedAt) return false;
  return escalatedAt === null || escalatedAt <= takenAt;
}

/**
 * A problem started, came back, stopped being silenced, or got worse. When its system has
 * an effective on-call attachment WITH an escalation policy a page opens and
 * escalates, once for every time the problem starts; a schedule alone only
 * assigns the current on-call person as the responder (no page), and so does a
 * policy whose filter holds the problem back. A silenced or already closed
 * problem does nothing.
 *
 * Every failure is thrown, so the event is delivered again: nobody may go
 * unpaged because one lookup failed.
 */
export async function onProblemOpened({
  problem,
  paging,
  resolveOnCall,
  setResponder,
  cause = "started",
  now = () => new Date(),
}: {
  /** The problem now; `undefined` when it is over or gone. */
  problem: ActiveProblem | undefined;
  paging: Pick<PagingService, "openPage">;
  resolveOnCall(args: { systemId: string; at: Date }): Promise<ResolvedOnCall>;
  setResponder: SetResponder;
  cause?: ProblemAlertCause;
  now?: () => Date;
}): Promise<
  | "skipped-filtered"
  | "paged"
  | "assigned"
  | "skipped-no-system"
  | "skipped-silenced"
  | "skipped-unattached"
  | "skipped-over"
> {
  if (!problem || problem.muted) return "skipped-silenced";
  const { id: problemId, systemId } = problem;
  if (!systemId) return "skipped-no-system";
  const result = await paging.openPage({
    systemId,
    problemId,
    occurrence: { episode: problem.episode, since: problem.noticedAt },
    title: problem.title,
    severity: problem.severity,
    source: "problem",
    requirePolicy: true,
    onlyWhen: {
      severity: problem.severity,
      kindId: problem.kindId,
      cause,
    },
  });
  switch (result.kind) {
    case "opened":
    case "existing": {
      return "paged";
    }
    case "closed": {
      return "skipped-over";
    }
    case "unknown": {
      throw new Error(`Who is on call could not be determined: ${result.reason}`);
    }
    case "unattached": {
      return "skipped-unattached";
    }
    case "filtered": {
      // A rise changes nothing about who handles it.
      const first = result.scheduleUserIds[0];
      if (cause === "started" && first) {
        await setResponder({ problemId, userId: first, onlyIfUnset: true });
      }
      return "skipped-filtered";
    }
    case "no-policy": {
      // Nothing held it back before, so getting worse changes nothing.
      if (cause === "rose") return "skipped-unattached";
      // A schedule without a policy: no paging, but the problem still gets the
      // person who is on call as its responder.
      const resolved = await resolveOnCall({ systemId, at: now() });
      const level = resolved.chain.levels[0];
      const first = level?.userIds[0];
      if (!first && level?.unreadable) {
        throw new Error(
          `Who is on call could not be determined: ${resolved.unknownReason ?? "the schedule could not be read"}`,
        );
      }
      if (!first) return "skipped-unattached";
      await setResponder({ problemId, userId: first, onlyIfUnset: true });
      return "assigned";
    }
  }
}

/**
 * Bring pages in line with the problems there are, from their state and not from
 * events: a page whose problem is over ends, and a problem on a system with an
 * escalation policy that nobody was paged for gets its page. The events do this
 * at once; this is what makes it happen when one of them was lost.
 *
 * A failed read is thrown and changes nothing: it is never "no problem". A page
 * or problem that fails does not keep the others from being looked at; the
 * failures are thrown together at the end.
 */
export async function matchPagesWithProblems({
  store,
  paging,
  listActiveProblems,
  pageSize,
  policyFiltersFor,
  openFor,
  now = () => new Date(),
}: {
  store: Pick<PageStore, "activeProblemPages" | "pagesOfProblems">;
  paging: Pick<PagingService, "resolve">;
  listActiveProblems(args: {
    problemIds?: string[];
    afterId?: string;
  }): Promise<ActiveProblem[]>;
  /** How many problems `listActiveProblems` returns, and takes, at most. */
  pageSize: number;
  /**
   * The filter of each of these systems whose effective attachment has an
   * escalation policy.
   */
  policyFiltersFor(args: {
    systemIds: string[];
  }): Promise<Map<string, PolicyAlertFilter>>;
  openFor(args: { problem: ActiveProblem }): Promise<unknown>;
  now?: () => Date;
}): Promise<{ resolved: number; opened: number }> {
  let resolved = 0;
  const failures: unknown[] = [];
  // Pages first, then problems: a page opened in between is not looked at.
  const pages = await store.activeProblemPages();
  for (let i = 0; i < pages.length; i += pageSize) {
    const batch = pages.slice(i, i + pageSize);
    const problems = await listActiveProblems({
      problemIds: [...new Set(batch.flatMap((page) => page.problemId ?? []))],
    });
    const active = new Map(problems.map((problem) => [problem.id, problem]));
    for (const page of batch) {
      const problem = active.get(page.problemId ?? "");
      const over =
        !problem ||
        (page.problemEpisode !== null && page.problemEpisode < problem.episode);
      if (!over) continue;
      try {
        if ((await paging.resolve({ pageId: page.id })) === "done")
          resolved += 1;
      } catch (error) {
        failures.push(error);
      }
    }
  }

  let opened = 0;
  let afterId: string | undefined;
  for (;;) {
    const problems = await listActiveProblems(afterId ? { afterId } : {});
    const at = now().getTime();
    /** Whether the event of something that happened at `since` is surely lost. */
    const dueSince = (problem: ActiveProblem, since: Date) =>
      since.getTime() <= at - EVENT_GRACE_MS &&
      since.getTime() > at - PAGE_PROBLEMS_SINCE_MS &&
      Math.max(problem.lastBadAt.getTime(), since.getTime()) >
        at - REPORTED_WITHIN_MS;
    const recent = problems.filter(
      (problem) =>
        problem.systemId !== null &&
        !problem.muted &&
        !problem.recovering &&
        (dueSince(problem, problem.noticedAt) ||
          (problem.escalatedAt !== null &&
            dueSince(problem, problem.escalatedAt))),
    );
    const known = await store.pagesOfProblems({
      problemIds: recent.map((problem) => problem.id),
    });
    const unpaged = recent.filter(
      (problem) =>
        !known.some(
          (page) =>
            page.problemId === problem.id &&
            coversOccurrence({
              page,
              occurrence: { episode: problem.episode, since: problem.noticedAt },
            }),
        ),
    );
    const filters =
      unpaged.length === 0
        ? new Map<string, PolicyAlertFilter>()
        : await policyFiltersFor({
            systemIds: [
              ...new Set(unpaged.flatMap((problem) => problem.systemId ?? [])),
            ],
          });
    for (const problem of unpaged) {
      const filter = problem.systemId ? filters.get(problem.systemId) : undefined;
      if (!filter || handledByPerson({ problem })) continue;
      // A rise is only news where the policy has a minimum severity.
      const since =
        filter.minSeverity !== "info" &&
        problem.escalatedAt &&
        problem.escalatedAt > problem.noticedAt
          ? problem.escalatedAt
          : problem.noticedAt;
      // `openFor` judges it again; skipped here so that a problem the policy
      // does not alert for is not looked at on every run.
      if (
        !dueSince(problem, since) ||
        decideProblemAlert({ filter, problem, cause: "started" }) !== "alert"
      ) {
        continue;
      }
      try {
        await openFor({ problem });
        opened += 1;
      } catch (error) {
        failures.push(error);
      }
    }
    if (problems.length < pageSize) break;
    afterId = problems.at(-1)?.id;
  }
  if (failures.length > 0) {
    throw new AggregateError(
      failures,
      `Not every on-call alert could be matched with its problem (failed: ${failures.length}): ${extractErrorMessage(failures[0])}`,
    );
  }
  return { resolved, opened };
}
