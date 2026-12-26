import { ORPCError } from "@orpc/server";
import type { ProblemTriggerPayload } from "@checkstack/problems-common";
import type { PagingService, ResolvedOnCall } from "./paging-service";

/** The problem facts paging needs beyond the trigger payload. */
export interface ProblemFacts {
  /** Silenced (muted or in maintenance): nobody is told, so nobody is paged. */
  muted: boolean;
  closed: boolean;
}

/**
 * What paging needs to know about the problem now. A problem that is gone needs
 * no page. Any OTHER failure is thrown, so the queue delivers the event again:
 * nobody may go unpaged because one lookup failed.
 */
export async function loadProblemFacts({
  getProblem,
}: {
  getProblem: () => Promise<{ mutedBy: unknown; closedAt: Date | null }>;
}): Promise<ProblemFacts | null> {
  try {
    const problem = await getProblem();
    return { muted: problem.mutedBy !== null, closed: problem.closedAt !== null };
  } catch (error) {
    if (error instanceof ORPCError && error.code === "NOT_FOUND") return null;
    throw error;
  }
}

/**
 * A problem opened. When its system has an effective on-call attachment WITH
 * an escalation policy the page opens and escalates; a schedule alone only
 * assigns the current on-call person as the responder (no page). A muted or
 * already closed problem does nothing.
 */
export async function onProblemOpened({
  payload,
  facts,
  paging,
  resolveOnCall,
  setResponder,
  now = () => new Date(),
}: {
  payload: Pick<
    ProblemTriggerPayload,
    "problemId" | "systemId" | "title" | "severity"
  >;
  facts: ProblemFacts | null;
  paging: Pick<PagingService, "openPage">;
  resolveOnCall(args: { systemId: string; at: Date }): Promise<ResolvedOnCall>;
  setResponder(args: {
    problemId: string;
    userId: string | null;
    onlyIfUnset: boolean;
  }): Promise<void>;
  now?: () => Date;
}): Promise<
  | "paged"
  | "assigned"
  | "skipped-no-system"
  | "skipped-silenced"
  | "skipped-unattached"
> {
  if (!payload.systemId) return "skipped-no-system";
  if (!facts || facts.muted || facts.closed) return "skipped-silenced";
  const result = await paging.openPage({
    systemId: payload.systemId,
    problemId: payload.problemId,
    title: payload.title,
    severity: payload.severity,
    source: "problem",
    requirePolicy: true,
  });
  if (result.kind === "opened" || result.kind === "existing") return "paged";
  if (result.kind === "no-policy") {
    // A schedule without a policy: no paging, but the problem still gets the
    // person who is on call as its responder.
    const resolved = await resolveOnCall({
      systemId: payload.systemId,
      at: now(),
    });
    const first = resolved.chain.levels[0]?.userIds[0];
    if (first) {
      await setResponder({
        problemId: payload.problemId,
        userId: first,
        onlyIfUnset: true,
      });
      return "assigned";
    }
  }
  return "skipped-unattached";
}
