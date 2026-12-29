import { createHash } from "node:crypto";

/**
 * What the trace search looks up: one number per service, operation and pair of
 * both that a trace has, kept on its summary. The search then never opens the
 * spans, and still works once they are deleted.
 */

/** A service and operation some span of a trace has. */
export interface TraceOperationKey {
  serviceName: string | null;
  spanName: string;
}

/** Terms kept per trace (three per operation at most). Later names are left out. */
export const MAX_SEARCH_TERMS = 1000;

/**
 * The term of a service, an operation, or a span with both, in one stream. A hash
 * keeps the row small whatever the names are; 52 bits fit a JS number exactly.
 */
export function searchTerm({
  streamId,
  serviceName,
  spanName,
}: {
  streamId: string;
  serviceName?: string;
  spanName?: string;
}): number {
  const key = JSON.stringify([streamId, serviceName ?? null, spanName ?? null]);
  return Number.parseInt(
    createHash("sha256").update(key).digest("hex").slice(0, 13),
    16,
  );
}

/** Every term of a trace, services first so the limit cuts them last. */
export function searchTermsOf({
  streamId,
  operations,
}: {
  streamId: string;
  operations: readonly TraceOperationKey[];
}): number[] {
  const terms = new Set<number>();
  for (const { serviceName } of operations) {
    if (serviceName !== null) terms.add(searchTerm({ streamId, serviceName }));
  }
  for (const { serviceName, spanName } of operations) {
    terms.add(searchTerm({ streamId, spanName }));
    if (serviceName !== null) {
      terms.add(searchTerm({ streamId, serviceName, spanName }));
    }
  }
  return [...terms].slice(0, MAX_SEARCH_TERMS);
}
