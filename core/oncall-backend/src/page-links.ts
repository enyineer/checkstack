import { ORPCError } from "@orpc/server";

/** What a new page is linked to, as far as the check needs it. */
export interface PageLinkReader {
  /** Throws NOT_FOUND (or FORBIDDEN) when the reader may not see the problem. */
  getProblem(args: { id: string }): Promise<{ systemId: string | null }>;
  /** Null, NOT_FOUND or FORBIDDEN when the reader may not see the incident. */
  getIncident(args: { id: string }): Promise<{ systemIds: string[] } | null>;
}

export type PageLinkVerdict =
  | { allowed: true }
  | { allowed: false; reason: string };

export const PROBLEM_NOT_LINKABLE =
  "This system has no such problem, or you cannot see it.";
export const INCIDENT_NOT_LINKABLE =
  "This system has no such incident, or you cannot see it.";

/** A hidden object and a missing one must look the same. */
async function readOrNull<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (
      error instanceof ORPCError &&
      (error.code === "NOT_FOUND" || error.code === "FORBIDDEN")
    ) {
      return null;
    }
    throw error;
  }
}

/**
 * Whether a page for `systemId` may name this problem and incident. `reader`
 * reads AS THE CALLER, so the objects' own read gates decide what may be
 * linked, and each must belong to the system the caller was authorized for:
 * the page later sets the problem's responder with a trusted client.
 */
export async function checkPageLinks({
  systemId,
  problemId,
  incidentId,
  reader,
}: {
  systemId: string;
  problemId: string | undefined;
  incidentId: string | undefined;
  reader: PageLinkReader;
}): Promise<PageLinkVerdict> {
  if (problemId) {
    const problem = await readOrNull(() =>
      reader.getProblem({ id: problemId }),
    );
    if (problem?.systemId !== systemId) {
      return { allowed: false, reason: PROBLEM_NOT_LINKABLE };
    }
  }
  if (incidentId) {
    const incident = await readOrNull(() =>
      reader.getIncident({ id: incidentId }),
    );
    if (!incident?.systemIds.includes(systemId)) {
      return { allowed: false, reason: INCIDENT_NOT_LINKABLE };
    }
  }
  return { allowed: true };
}
