import { extractErrorMessage, resolveText } from "@checkstack/common";
import type { AuthUser } from "@checkstack/backend-api";
import {
  buildCoverageGapHref,
  type CoverageGap,
  type TriageScope,
} from "@checkstack/triage-common";
import type { TriageCoverageGap } from "@checkstack/triage-backend-api";

/** A contributor that does not answer within this long is left out (and the result is partial). */
export const COVERAGE_GAP_TIMEOUT_MS = 5000;

/** Default position of a gap that sets no `order`. */
const DEFAULT_ORDER = 100;

/** The contributions in the order Home lists them: `order`, then id. */
export function orderCoverageGaps(
  gaps: readonly TriageCoverageGap[],
): TriageCoverageGap[] {
  return gaps.toSorted(
    (a, b) =>
      (a.order ?? DEFAULT_ORDER) - (b.order ?? DEFAULT_ORDER) ||
      a.id.localeCompare(b.id),
  );
}

async function withTimeout<T>({
  run,
  timeoutMs,
}: {
  run: () => Promise<T>;
  timeoutMs: number;
}): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`no answer within ${timeoutMs} ms`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Ask every contributor ONCE for its count over `systemIds` (already narrowed
 * to what the principal may see). A zero (or invalid) count is omitted; a
 * contributor that throws or times out is logged and left out, and the result
 * says so with `partial` instead of failing the whole call.
 */
export async function collectCoverageGaps({
  gaps,
  systemIds,
  principal,
  scope,
  environmentId,
  listHref,
  logger,
  timeoutMs = COVERAGE_GAP_TIMEOUT_MS,
}: {
  gaps: readonly TriageCoverageGap[];
  systemIds: string[];
  principal: AuthUser;
  /** The effective scope the ids were resolved for. */
  scope: TriageScope;
  environmentId?: string | null;
  /** Path of the systems list a gap's link opens (the directory's `systemsListHref`). */
  listHref: string | undefined;
  logger: { warn(message: string): void };
  timeoutMs?: number;
}): Promise<{ items: CoverageGap[]; partial: boolean }> {
  if (systemIds.length === 0 || gaps.length === 0 || !listHref) {
    return { items: [], partial: false };
  }
  const ordered = orderCoverageGaps(gaps);
  const settled = await Promise.allSettled(
    ordered.map((gap) =>
      withTimeout({
        run: () => gap.describe({ systemIds, principal }),
        timeoutMs,
      }),
    ),
  );
  const items: CoverageGap[] = [];
  let partial = false;
  for (const [index, result] of settled.entries()) {
    const gap = ordered[index];
    if (!gap) continue;
    if (result.status === "rejected") {
      partial = true;
      logger.warn(
        `[triage] coverage gap ${gap.id} failed: ${extractErrorMessage(result.reason)}`,
      );
      continue;
    }
    const affected = result.value.systemIds.length;
    if (affected < 1) continue;
    items.push({
      id: gap.id,
      label: resolveText(gap.label),
      count: affected,
      href: buildCoverageGapHref({
        path: listHref,
        gapId: gap.id,
        scope,
        environmentId,
      }),
    });
  }
  return { items, partial };
}

/**
 * The systems with ONE gap, from the same contributor (and the same
 * `describe`) that produced its count, so the list a link opens and the count
 * Home shows cannot disagree. Unlike {@link collectCoverageGaps} a failure or
 * timeout is thrown, never an empty list: "no systems" must not stand for
 * "could not tell".
 */
export async function listCoverageGapSystems({
  gap,
  systemIds,
  principal,
  timeoutMs = COVERAGE_GAP_TIMEOUT_MS,
}: {
  gap: TriageCoverageGap;
  systemIds: string[];
  principal: AuthUser;
  timeoutMs?: number;
}): Promise<string[]> {
  if (systemIds.length === 0) return [];
  const { systemIds: affected } = await withTimeout({
    run: () => gap.describe({ systemIds, principal }),
    timeoutMs,
  });
  return affected;
}
