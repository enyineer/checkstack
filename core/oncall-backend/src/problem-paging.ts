import { extractErrorMessage } from "@checkstack/common";
import type { ActiveProblem } from "@checkstack/problems-common";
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
 * A problem started, came back, or stopped being silenced. When its system has
 * an effective on-call attachment WITH an escalation policy a page opens and
 * escalates, once for every time the problem starts; a schedule alone only
 * assigns the current on-call person as the responder (no page). A silenced or
 * already closed problem does nothing.
 *
 * Every failure is thrown, so the event is delivered again: nobody may go
 * unpaged because one lookup failed.
 */
export async function onProblemOpened({
  problem,
  paging,
  resolveOnCall,
  setResponder,
  now = () => new Date(),
}: {
  /** The problem now; `undefined` when it is over or gone. */
  problem: ActiveProblem | undefined;
  paging: Pick<PagingService, "openPage">;
  resolveOnCall(args: { systemId: string; at: Date }): Promise<ResolvedOnCall>;
  setResponder: SetResponder;
  now?: () => Date;
}): Promise<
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
    case "no-policy": {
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
  systemsWithPolicy,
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
  /** Which of these systems have an effective attachment with an escalation policy. */
  systemsWithPolicy(args: { systemIds: string[] }): Promise<Set<string>>;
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
    const recent = problems.filter(
      (problem) =>
        problem.systemId !== null &&
        !problem.muted &&
        !problem.recovering &&
        problem.noticedAt.getTime() <= at - EVENT_GRACE_MS &&
        problem.noticedAt.getTime() > at - PAGE_PROBLEMS_SINCE_MS &&
        Math.max(problem.lastBadAt.getTime(), problem.noticedAt.getTime()) >
          at - REPORTED_WITHIN_MS,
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
    const paged =
      unpaged.length === 0
        ? new Set<string>()
        : await systemsWithPolicy({
            systemIds: [
              ...new Set(unpaged.flatMap((problem) => problem.systemId ?? [])),
            ],
          });
    for (const problem of unpaged) {
      if (!problem.systemId || !paged.has(problem.systemId)) continue;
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
