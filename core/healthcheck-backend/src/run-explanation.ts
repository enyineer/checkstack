/**
 * Backend side of the run explanation (`explainRun` in healthcheck-common):
 * resolves each check item's distinguishing name from its collector
 * (`describeInstance`, over the item's config and stored result) and its
 * result contract, so the explanation names "“Player <*> was kicked”
 * pattern" and "Occurrences", never "Pattern occurrence" five times and
 * "occurrenceCount".
 *
 * Read-time, from the CURRENT check config: old runs gain the names too, and
 * nothing extra is stored on a run.
 */
import type { CollectorRegistry, RegisteredCollector } from "@checkstack/backend-api";
import { resolveText } from "@checkstack/common";
import {
  explainRun,
  storedCollectorEntries,
  visibleCollectorFields,
  type CollectorConfigEntry,
  type EnvelopeCollectorInfo,
  type RunExplanation,
} from "@checkstack/healthcheck-common";

/** Longest item name kept (a name is a label, not a dump of the config). */
export const MAX_INSTANCE_LABEL_CHARS = 80;

/** A stored value parsed (migrated, then validated), or `undefined`. */
async function parsedOrUndefined<T>(parse: () => Promise<T>): Promise<T | undefined> {
  try {
    return await parse();
  } catch {
    return undefined;
  }
}

/**
 * The collector's own name for one instance, or `undefined`. Config and
 * result are migrated and parsed against the collector's versioned schemas
 * first (stored data can be of an older shape); a value that does not parse
 * is passed as absent, and a throw is treated as "no name".
 */
export async function describeCollectorInstance({
  registered,
  config,
  result,
}: {
  registered: RegisteredCollector | undefined;
  config: unknown;
  result: unknown;
}): Promise<string | undefined> {
  const describe = registered?.collector.describeInstance;
  if (!registered || !describe) return undefined;
  const { collector } = registered;
  const [parsedConfig, parsedResult] = await Promise.all([
    config === undefined
      ? undefined
      : parsedOrUndefined(() => collector.config.parseStoredAssumingV1({ rawData: config })),
    result === undefined ? undefined : parsedOrUndefined(() => collector.result.parseAssumingV1(result)),
  ]);
  try {
    const name = describe.call(collector, { config: parsedConfig, result: parsedResult });
    const oneLine = name?.replaceAll(/\s+/g, " ").trim();
    if (!oneLine) return undefined;
    return oneLine.length > MAX_INSTANCE_LABEL_CHARS
      ? `${oneLine.slice(0, MAX_INSTANCE_LABEL_CHARS - 1)}…`
      : oneLine;
  } catch {
    return undefined;
  }
}

/**
 * Display info for every item of a run (or a draft): the check's configured
 * entries in config order, plus any stored entry the config no longer has.
 */
export async function envelopeCollectorsFor({
  entries,
  result,
  collectorRegistry,
}: {
  /** The check's collector entries (current config, or the Test now draft). */
  entries: ReadonlyArray<CollectorConfigEntry>;
  /** The run's stored `result`, when there is one (instance names may read it). */
  result?: unknown;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
}): Promise<EnvelopeCollectorInfo[]> {
  const stored = new Map(storedCollectorEntries(result));
  const configuredInfos = entries.map((entry, order) =>
    infoFor({
      entryId: entry.id,
      collectorId: entry.collectorId,
      config: entry.config,
      stored: stored.get(entry.id),
      order,
      collectorRegistry,
    }),
  );
  const configured = new Set(entries.map((entry) => entry.id));
  const droppedInfos = [...stored].flatMap(([entryId, fields]) => {
    if (configured.has(entryId)) return [];
    const collectorId = typeof fields._collectorId === "string" ? fields._collectorId : undefined;
    if (!collectorId) return [];
    return [infoFor({ entryId, collectorId, config: undefined, stored: fields, collectorRegistry })];
  });
  return Promise.all([...configuredInfos, ...droppedInfos]);
}

async function infoFor({
  entryId,
  collectorId,
  config,
  stored,
  order,
  collectorRegistry,
}: {
  entryId: string;
  collectorId: string;
  config: unknown;
  stored: Record<string, unknown> | undefined;
  order?: number;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
}): Promise<EnvelopeCollectorInfo> {
  const registered = collectorRegistry.getCollector(collectorId);
  const instanceLabel = await describeCollectorInstance({
    registered,
    config,
    result: stored ? visibleCollectorFields(stored) : undefined,
  });
  return {
    entryId,
    collectorId,
    label: registered ? resolveText(registered.collector.label) : collectorId,
    ...(instanceLabel ? { instanceLabel } : {}),
    ...(order === undefined ? {} : { order }),
    ...(registered ? { contract: registered.collector.resultContract.toDto() } : {}),
  };
}

/** The explanation of one stored run, against its check's current collectors. */
export async function explainStoredRun({
  result,
  entries,
  collectorRegistry,
}: {
  result: unknown;
  entries: ReadonlyArray<CollectorConfigEntry>;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
}): Promise<RunExplanation> {
  return explainRun({
    run: result,
    collectors: await envelopeCollectorsFor({ entries, result, collectorRegistry }),
  });
}

/**
 * Attach `explanation` to each run, reading each run's check collectors from
 * `collectorsByConfiguration` (a check that no longer exists explains with the
 * stored collector ids only).
 */
export async function withRunExplanations<
  TRun extends { configurationId: string; result: Record<string, unknown> },
>({
  runs,
  collectorsByConfiguration,
  collectorRegistry,
}: {
  runs: ReadonlyArray<TRun>;
  collectorsByConfiguration: ReadonlyMap<string, ReadonlyArray<CollectorConfigEntry>>;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
}): Promise<Array<TRun & { explanation: RunExplanation }>> {
  return Promise.all(
    runs.map(async (run) => ({
      ...run,
      explanation: await explainStoredRun({
        result: run.result,
        entries: collectorsByConfiguration.get(run.configurationId) ?? [],
        collectorRegistry,
      }),
    })),
  );
}
