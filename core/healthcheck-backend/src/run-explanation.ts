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
import type {
  CollectorRegistry,
  CollectorResultWords,
  HealthCheckRegistry,
  RegisteredCollector,
} from "@checkstack/healthcheck-backend-api";
import { resolveText, unknownName } from "@checkstack/common";
import {
  AssertionOutcomeSchema,
  collectorErrorOf,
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
 *
 * `instanceText` is the text resolved from the CURRENT config in batch
 * ({@link resolveInstanceTexts}), for an old run whose result lacks it (a run
 * recorded before the evidence field existed).
 */
export async function describeCollectorInstance({
  registered,
  config,
  result,
  instanceText,
}: {
  registered: RegisteredCollector | undefined;
  config: unknown;
  result: unknown;
  instanceText?: string;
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
    const name = describe.call(collector, {
      config: parsedConfig,
      result: parsedResult,
      ...(instanceText ? { instanceText } : {}),
    });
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
 * The CURRENT config's identifying text for every configured entry, in ONE
 * batched lookup per collector ({@link CollectorStrategy.resolveInstanceText}),
 * keyed by entry id. It is what names an old run whose result does not carry
 * the text itself (a run recorded before the field existed). A collector that
 * does not implement the hook, or whose lookup fails, contributes nothing (the
 * entry keeps its stored name). No N+1: each collector is asked once with every
 * one of its instances' parsed configs.
 */
export async function resolveInstanceTexts({
  entries,
  collectorRegistry,
}: {
  entries: ReadonlyArray<CollectorConfigEntry>;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
}): Promise<Map<string, string>> {
  const byCollector = new Map<string, CollectorConfigEntry[]>();
  for (const entry of entries) {
    const group = byCollector.get(entry.collectorId) ?? [];
    group.push(entry);
    byCollector.set(entry.collectorId, group);
  }
  const texts = new Map<string, string>();
  await Promise.all(
    [...byCollector].map(async ([collectorId, group]) => {
      const registered = collectorRegistry.getCollector(collectorId);
      const resolve = registered?.collector.resolveInstanceText;
      if (!registered || !resolve) return;
      const configs = await Promise.all(
        group.map((entry) =>
          parsedOrUndefined(() =>
            registered.collector.config.parseStoredAssumingV1({ rawData: entry.config }),
          ),
        ),
      );
      // A lookup throw is "no name", like a throwing describeInstance.
      const resolved = await parsedOrUndefined(() =>
        resolve.call(registered.collector, { configs }),
      );
      if (!resolved) return;
      for (const [index, entry] of group.entries()) {
        const text = resolved[index];
        if (text) texts.set(entry.id, text);
      }
    }),
  );
  return texts;
}

/**
 * Display info for every item of a run (or a draft): the check's configured
 * entries in config order, plus any stored entry the config no longer has.
 * Each configured entry is named from its CURRENT config AND the stored result;
 * a text the result lacks (an old run's pattern) is resolved from the config in
 * one batched lookup ({@link resolveInstanceTexts}) unless the caller passes
 * `instanceTextByEntryId` (so a whole page resolves once).
 */
export async function envelopeCollectorsFor({
  entries,
  result,
  collectorRegistry,
  instanceTextByEntryId,
}: {
  /** The check's collector entries (current config, or the Test now draft). */
  entries: ReadonlyArray<CollectorConfigEntry>;
  /** The run's stored `result`, when there is one (instance names may read it). */
  result?: unknown;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
  /** Precomputed config texts ({@link resolveInstanceTexts}); skips the lookup. */
  instanceTextByEntryId?: ReadonlyMap<string, string>;
}): Promise<EnvelopeCollectorInfo[]> {
  const stored = new Map(storedCollectorEntries(result));
  const texts =
    instanceTextByEntryId ?? (await resolveInstanceTexts({ entries, collectorRegistry }));
  const configuredInfos = entries.map((entry, order) =>
    infoFor({
      entryId: entry.id,
      collectorId: entry.collectorId,
      config: entry.config,
      stored: stored.get(entry.id),
      order,
      instanceText: texts.get(entry.id),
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

/** The fields and paths a stored item holds or a rule of it read. */
function askedFields(stored: Record<string, unknown>): Array<{ field: string; jsonPath?: string }> {
  const asked = new Map<string, { field: string; jsonPath?: string }>(
    Object.keys(visibleCollectorFields(stored)).map((field) => [field, { field }]),
  );
  for (const outcome of Array.isArray(stored._assertions) ? stored._assertions : []) {
    const parsed = AssertionOutcomeSchema.safeParse(outcome);
    if (!parsed.success) continue;
    const field = parsed.data.field.replace(/\.\$$/, "");
    const { jsonPath } = parsed.data;
    asked.set(`${field}|${jsonPath ?? ""}`, { field, ...(jsonPath ? { jsonPath } : {}) });
  }
  return [...asked.values()];
}

/** The collector's own words for one stored item; a hook that throws has none. */
async function describeCollectorResult({
  registered,
  config,
  stored,
}: {
  registered: RegisteredCollector | undefined;
  config: unknown;
  stored: Record<string, unknown> | undefined;
}): Promise<CollectorResultWords> {
  const describe = registered?.collector.describeResult;
  if (!registered || !describe || !stored) return {};
  const { collector } = registered;
  const parsedConfig =
    config === undefined
      ? undefined
      : await parsedOrUndefined(() => collector.config.parseStoredAssumingV1({ rawData: config }));
  const error = collectorErrorOf(stored);
  try {
    return describe.call(collector, {
      config: parsedConfig,
      result: visibleCollectorFields(stored),
      fields: askedFields(stored),
      ...(error ? { error } : {}),
    });
  } catch {
    return {};
  }
}

/** Where a check connects to ("orders-db:5432"), from its strategy; `undefined` when it cannot say. */
export async function checkTarget({
  strategyId,
  config,
  strategyRegistry,
}: {
  strategyId: string;
  config: Record<string, unknown>;
  strategyRegistry: Pick<HealthCheckRegistry, "getStrategy"> | undefined;
}): Promise<string | undefined> {
  const strategy = strategyRegistry?.getStrategy(strategyId);
  if (!strategy?.describeTarget) return undefined;
  // Parsed for its defaults (a port left out); an unreadable one is asked as stored.
  const parsed = await parsedOrUndefined(() => strategy.config.parseStoredAssumingV1({ rawData: config }));
  try {
    return strategy.describeTarget({ config: (parsed as Record<string, unknown> | undefined) ?? config });
  } catch {
    return undefined;
  }
}

async function infoFor({
  entryId,
  collectorId,
  config,
  stored,
  order,
  instanceText,
  collectorRegistry,
}: {
  entryId: string;
  collectorId: string;
  config: unknown;
  stored: Record<string, unknown> | undefined;
  order?: number;
  instanceText?: string;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
}): Promise<EnvelopeCollectorInfo> {
  const registered = collectorRegistry.getCollector(collectorId);
  const instanceLabel = await describeCollectorInstance({
    registered,
    config,
    result: stored ? visibleCollectorFields(stored) : undefined,
    instanceText,
  });
  const words = await describeCollectorResult({ registered, config, stored });
  return {
    entryId,
    collectorId,
    label: registered ? resolveText(registered.collector.label) : unknownName({ thing: "check item" }),
    ...(instanceLabel ? { instanceLabel } : {}),
    ...(registered
      ? {
          instanceNoun: {
            singular: resolveText(registered.collector.instanceNoun.singular),
            plural: resolveText(registered.collector.instanceNoun.plural),
          },
        }
      : {}),
    ...(order === undefined ? {} : { order }),
    ...(registered ? { contract: registered.collector.resultContract.toDto() } : {}),
    ...(words.fields && words.fields.length > 0 ? { fields: words.fields } : {}),
    ...(words.error ? { error: words.error } : {}),
  };
}

/** The explanation of one stored run, against its check's current collectors. */
export async function explainStoredRun({
  result,
  entries,
  collectorRegistry,
  instanceTextByEntryId,
  target,
}: {
  result: unknown;
  entries: ReadonlyArray<CollectorConfigEntry>;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
  /** Precomputed config texts, so a page resolves them once ({@link withRunExplanations}). */
  instanceTextByEntryId?: ReadonlyMap<string, string>;
  target?: string;
}): Promise<RunExplanation> {
  return explainRun({
    run: result,
    ...(target ? { target } : {}),
    collectors: await envelopeCollectorsFor({
      entries,
      result,
      collectorRegistry,
      instanceTextByEntryId,
    }),
  });
}

/** The settings of a check that explaining its runs reads. */
export interface ExplainedCheck {
  strategyId: string;
  config: Record<string, unknown>;
  collectors: ReadonlyArray<CollectorConfigEntry>;
}

/**
 * Attach `explanation` to each run, reading each run's check from
 * `checksById` (a check that no longer exists explains with the
 * stored collector ids only).
 *
 * Every check's config texts are resolved in ONE batched lookup for the whole
 * page ({@link resolveInstanceTexts}), not one per run or per instance, so an
 * old run reads by its real pattern without an N+1.
 */
export async function withRunExplanations<
  TRun extends { configurationId: string; result: Record<string, unknown> },
>({
  runs,
  checksById,
  collectorRegistry,
  strategyRegistry,
  detail = false,
}: {
  runs: ReadonlyArray<TRun>;
  /** The current settings of each run's check (absent: the check was deleted). */
  checksById: ReadonlyMap<string, ExplainedCheck>;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
  strategyRegistry: Pick<HealthCheckRegistry, "getStrategy">;
  /** One run in full: keeps the words of every field. A list leaves them out. */
  detail?: boolean;
}): Promise<Array<TRun & { explanation: RunExplanation }>> {
  const seen = new Set<string>();
  const allEntries = [...checksById.values()].flatMap((check) => check.collectors).filter((entry) => {
    if (seen.has(entry.id)) return false;
    seen.add(entry.id);
    return true;
  });
  const instanceTextByEntryId = await resolveInstanceTexts({ entries: allEntries, collectorRegistry });
  const targets = new Map(
    await Promise.all(
      [...checksById].map(
        async ([id, check]) => [id, await checkTarget({ ...check, strategyRegistry })] as const,
      ),
    ),
  );
  return Promise.all(
    runs.map(async (run) => {
      const target = targets.get(run.configurationId);
      const explanation = await explainStoredRun({
        result: run.result,
        entries: checksById.get(run.configurationId)?.collectors ?? [],
        collectorRegistry,
        instanceTextByEntryId,
        ...(target ? { target } : {}),
      });
      return {
        ...run,
        explanation: detail
          ? explanation
          : { ...explanation, items: explanation.items.map(({ fields: _fields, ...item }) => item) },
      };
    }),
  );
}
