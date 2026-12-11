import { readSystemFilter } from "@checkstack/common";
import { z } from "zod";
import type { QuickStartDraft } from "../components/editor/quick-start-draft";

/**
 * The health-check editor route param (`configId`) is either a persisted
 * configuration id or the literal `"new"` sentinel for an unsaved check.
 *
 * Plugin editor sections mount on this id and fire parent-scoped queries whose
 * `enabled: !!configurationId` guard is DEFEATED by the truthy `"new"`
 * sentinel. Collapsing it to `undefined` restores those guards.
 */
export function resolvePersistedConfigId(
  configId: string | undefined,
): string | undefined {
  return configId && configId !== "new" ? configId : undefined;
}

const QuickStartDraftSchema: z.ZodType<QuickStartDraft> = z.object({
  strategyId: z.string().min(1),
  templateId: z.string().optional(),
  name: z.string().optional(),
  config: z.record(z.string(), z.unknown()),
  collectors: z.array(
    z.object({ collectorId: z.string().min(1), config: z.record(z.string(), z.unknown()) }),
  ),
  systemId: z.string().optional(),
});

const QuickStartStateSchema = z.object({ quickStartDraft: QuickStartDraftSchema });

/** What the create route (`/health-checks/new`) starts the editor with. */
export interface CreatePrefill {
  /** A check type picked elsewhere (`?strategy=`, kept for old links). */
  strategyId?: string;
  /** A system to assign the new check to (`?system=`, or the legacy `?systemId=`). */
  systemId?: string;
  /** The quick start's draft (router state `{ quickStartDraft }`). */
  quickStart?: QuickStartDraft;
}

/**
 * Read the create route's prefill: router state from the quick start wins,
 * then the query (`?strategy=`, `?system=`). Router state is untyped
 * history data, so it is parsed, never trusted.
 */
export function resolveCreatePrefill({
  search,
  state,
}: {
  search: URLSearchParams;
  state: unknown;
}): CreatePrefill {
  const parsed = QuickStartStateSchema.safeParse(state);
  const quickStart = parsed.success ? parsed.data.quickStartDraft : undefined;
  const strategyId = quickStart?.strategyId ?? (search.get("strategy") || undefined);
  const systemId = quickStart?.systemId ?? readSystemFilter({ searchParams: search });
  return {
    ...(strategyId ? { strategyId } : {}),
    ...(systemId ? { systemId } : {}),
    ...(quickStart ? { quickStart } : {}),
  };
}
