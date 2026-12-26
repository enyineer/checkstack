/**
 * The plain-language story of a health-check problem.
 *
 * Built on EVERY report from the stored (secret-masked) run, through the same
 * `explainRun` the run detail page reads, so the problem page, notifications
 * and AI tools say the same thing the run page does:
 *
 * - the headline names the check and what broke, never an id;
 * - failing rules are grouped by exact rule per collector type (the symptom is
 *   the field's `symptom` phrase from its collector contract), and each item is
 *   a collector INSTANCE named by `describeInstance` ("up{job=\"centrifugo\"}");
 * - the items of the same collector type that passed the rule are listed as
 *   `ok`, so "4 of 5" is visible;
 * - every id in the story (group, item) is stable across runs, so the platform
 *   can compare the story at open with the story now.
 *
 * Pure: no IO. The reporter resolves the collector infos.
 */
import { countLabel, defineMessages, type StoredText } from "@checkstack/common";
import { catalogSystemStoryLink } from "@checkstack/catalog-common";
import type { CollectorRegistry, HealthStoryLink } from "@checkstack/healthcheck-backend-api";
import {
  HEALTH_RUN_LINK_RESOURCE_TYPE,
  HEALTH_STORY_LINK_KINDS,
  HEALTH_STORY_LINK_NAMESPACE,
  explainRun,
  healthCheckResourceTypes,
  healthRunLinkId,
  itemErrorText,
  pluginMetadata,
  type EnvelopeCollectorInfo,
  type RunExplanationItem,
  type RunExplanationRule,
} from "@checkstack/healthcheck-common";
import type {
  FindingGroupInput,
  FindingItemInput,
  ProblemStoryInput,
  StoryFactInput,
  StoryLinkInput,
} from "@checkstack/problems-common";

/** Longest text kept in a fact value. */
const FACT_VALUE_MAX = 200;

const messages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    headlineSingle: "{check} {symptom}",
    headlineOneOfMany: "“{item}” in {check} {symptom}",
    headlineSomeOfMany: "{count} in {check} {symptom}",
    headlineMixedOne: "“{item}” in {check} is failing",
    headlineMixedMany: "{count} in {check} are failing",
    headlineMixedSingle: "{check} {symptom} (and {more} more problems)",
    headlineDown: "{check} is down: {reason}",
    headlineDownMany: "{count} in {check} could not complete",
    headlineGeneric: "{check} is failing: {reason}",
    headlineBare: "{check} is failing",
    problemStoryItem: "{name}",
    problemStoryCheckName: "{name}",
    problemStoryTransportSymptom: "Could not complete",
    problemStoryOutcomeFallback: "{field} was not as expected",
    problemStoryFieldError: "Error",
    problemStoryOpenCheck: "Open check",
    problemStoryOpenRun: "Open this run",
    problemStoryRunName: "Run of {name}",
    problemStoryMissingValue: "missing",
  },
});

/** A stored text for a message of this plugin with its `{param}` values. */
function say({
  key,
  params,
}: {
  key: keyof typeof messages;
  params?: Record<string, string | number>;
}): StoredText {
  const ref = messages[key];
  return {
    key: ref.key,
    default: ref.default,
    ...(params && Object.keys(params).length > 0 ? { params } : {}),
  };
}

function clip({ text, max }: { text: string; max: number }): string {
  const flat = text.replaceAll(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** FNV-1a, enough to keep an over-long id short and stable. */
function shortHash({ text }: { text: string }): string {
  let hash = 0x81_1C_9D_C5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.codePointAt(index)!;
    hash = Math.imul(hash, 0x01_00_01_93);
  }
  return (hash >>> 0).toString(36);
}

/** An id within the story limit that stays the same for the same input. */
function stableId({ text }: { text: string }): string {
  return text.length <= 150 ? text : `${text.slice(0, 120)}~${shortHash({ text })}`;
}

function capitalize({ text }: { text: string }): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The collector's own label, for the item's context line. */
function collectorLabelOf({ info }: { info: EnvelopeCollectorInfo | undefined }): StoredText | undefined {
  if (!info) return undefined;
  return { key: `${info.collectorId ?? info.entryId}.label`, default: info.label };
}

interface FailingGroup {
  id: string;
  collectorId: string;
  symptomPhrase: string | undefined;
  symptom: StoredText;
  /** The rule (any member: the group is one exact rule) its facts are read from. */
  field: string;
  fieldLabel: string;
  failingByItem: Map<string, RunExplanationRule>;
}

/** The symptom of a rule's group: the contract's phrase, or the field said plainly. */
function symptomOf({
  collectorId,
  rule,
}: {
  collectorId: string;
  rule: RunExplanationRule;
}): { phrase: string | undefined; text: StoredText } {
  if (rule.symptom) {
    return {
      phrase: rule.symptom,
      text: {
        key: `${collectorId}.symptom.${rule.field}`,
        default: capitalize({ text: rule.symptom }),
      },
    };
  }
  return {
    phrase: undefined,
    text: say({ key: "problemStoryOutcomeFallback", params: { field: rule.fieldLabel } }),
  };
}

function factOf({
  collectorId,
  rule,
}: {
  collectorId: string;
  rule: RunExplanationRule;
}): StoryFactInput {
  return {
    field: { key: `${collectorId}.field.${rule.field}`, default: rule.fieldLabel },
    ...(rule.measured
      ? {
          value: {
            type: "number" as const,
            value: rule.measured.value,
            ...(rule.measured.unit ? { unit: rule.measured.unit } : {}),
          },
          worseWhen: rule.measured.worseWhen,
        }
      : {
          value: clip({
            text: rule.actual ?? messages.problemStoryMissingValue.default,
            max: FACT_VALUE_MAX,
          }),
        }),
    ...(rule.expected ? { expected: clip({ text: rule.expected, max: FACT_VALUE_MAX }) } : {}),
  };
}

function itemOf({
  item,
  info,
  state,
  facts,
}: {
  item: RunExplanationItem;
  info: EnvelopeCollectorInfo | undefined;
  state: FindingItemInput["state"];
  facts: StoryFactInput[];
}): FindingItemInput {
  const context = collectorLabelOf({ info });
  return {
    id: item.entryId,
    label: say({ key: "problemStoryItem", params: { name: clip({ text: item.label, max: 200 }) } }),
    ...(context ? { context } : {}),
    state,
    facts,
  };
}

/**
 * Pure. The story of one run of a check. `run` is the stored run result;
 * `collectors` the check's items with their names and result contracts
 * (`envelopeCollectorsFor`).
 */
export function buildHealthProblemStory({
  checkName,
  configurationId,
  systemId,
  runId,
  run,
  collectors,
  contributedLinks = [],
  target,
}: {
  checkName: string;
  configurationId: string;
  systemId: string;
  /** Where the check connects to: "orders-db:5432". */
  target?: string;
  /** The stored run, when it has one (a failure that stored no run has none). */
  runId?: string;
  run: Record<string, unknown> | undefined;
  collectors: ReadonlyArray<EnvelopeCollectorInfo>;
  /** Links the check's strategy and collectors contribute ({@link collectContributedLinks}). */
  contributedLinks?: ReadonlyArray<HealthStoryLink>;
}): ProblemStoryInput {
  const explanation = explainRun({ run, collectors, ...(target ? { target } : {}) });
  const infoById = new Map(collectors.map((info) => [info.entryId, info]));
  const itemById = new Map(explanation.items.map((item) => [item.entryId, item]));
  const collectorIdOf = (entryId: string): string =>
    infoById.get(entryId)?.collectorId ?? itemById.get(entryId)?.collectorId ?? entryId;

  // Items that could not complete: their own group, one fact: the error.
  const erroredItems = explanation.items.filter((item) => item.error !== undefined);
  const erroredIds = new Set(erroredItems.map((item) => item.entryId));

  // Failing rules, grouped by (collector type, exact rule).
  const groups = new Map<string, FailingGroup>();
  for (const rule of explanation.rules) {
    if (!rule.failing || erroredIds.has(rule.itemId)) continue;
    const collectorId = collectorIdOf(rule.itemId);
    const id = stableId({ text: `rule:${collectorId}:${rule.key}` });
    let group = groups.get(id);
    if (!group) {
      const symptom = symptomOf({ collectorId, rule });
      group = {
        id,
        collectorId,
        symptomPhrase: symptom.phrase,
        symptom: symptom.text,
        field: rule.field,
        fieldLabel: rule.fieldLabel,
        failingByItem: new Map(),
      };
      groups.set(id, group);
    }
    if (!group.failingByItem.has(rule.itemId)) group.failingByItem.set(rule.itemId, rule);
  }

  const findings: FindingGroupInput[] = [];

  if (erroredItems.length > 0) {
    findings.push({
      id: "transport",
      symptom: say({ key: "problemStoryTransportSymptom" }),
      items: erroredItems.map((item) =>
        itemOf({
          item,
          info: infoById.get(item.entryId),
          state: "failing",
          facts: [
            {
              field: say({ key: "problemStoryFieldError" }),
              value: clip({ text: itemErrorText(item), max: FACT_VALUE_MAX }),
            },
          ],
        }),
      ),
    });
  }

  for (const group of groups.values()) {
    const items: FindingItemInput[] = [];
    for (const [entryId, rule] of group.failingByItem) {
      const item = itemById.get(entryId);
      if (!item) continue;
      items.push(
        itemOf({
          item,
          info: infoById.get(entryId),
          state: "failing",
          facts: [factOf({ collectorId: group.collectorId, rule })],
        }),
      );
    }
    // The items of the same collector type that held the same rule.
    const okRules = new Map<string, RunExplanationRule>();
    for (const rule of explanation.rules) {
      if (rule.failing || rule.state !== "pass") continue;
      if (collectorIdOf(rule.itemId) !== group.collectorId) continue;
      if (stableId({ text: `rule:${group.collectorId}:${rule.key}` }) !== group.id) continue;
      if (!okRules.has(rule.itemId)) okRules.set(rule.itemId, rule);
    }
    for (const [entryId, rule] of okRules) {
      const item = itemById.get(entryId);
      if (!item || group.failingByItem.has(entryId) || erroredIds.has(entryId)) continue;
      items.push(
        itemOf({
          item,
          info: infoById.get(entryId),
          state: "ok",
          facts: rule.actual ? [factOf({ collectorId: group.collectorId, rule })] : [],
        }),
      );
    }
    if (items.length > 0) findings.push({ id: group.id, symptom: group.symptom, items });
  }

  return {
    headline: headlineOf({
      checkName,
      explanationHeadline: explanation.headline,
      totalItems: explanation.items.length,
      erroredItems,
      groups: [...groups.values()],
      itemById,
      nouns: explanation.items.map((item) => infoById.get(item.entryId)?.instanceNoun),
    }),
    findings,
    links: linksOf({ checkName, configurationId, systemId, runId, contributedLinks }),
  };
}

function headlineOf({
  checkName,
  explanationHeadline,
  totalItems,
  erroredItems,
  groups,
  itemById,
  nouns,
}: {
  checkName: string;
  explanationHeadline: string | undefined;
  totalItems: number;
  erroredItems: ReadonlyArray<RunExplanationItem>;
  groups: ReadonlyArray<FailingGroup>;
  itemById: ReadonlyMap<string, RunExplanationItem>;
  /** The instance noun of each item of the run (undefined: collector not installed). */
  nouns: ReadonlyArray<{ singular: string; plural: string } | undefined>;
}): StoredText {
  const check = clip({ text: checkName, max: 120 });
  const failingIds = new Set<string>(erroredItems.map((item) => item.entryId));
  for (const group of groups) {
    for (const entryId of group.failingByItem.keys()) failingIds.add(entryId);
  }
  const failing = failingIds.size;
  const total = Math.max(totalItems, failing);
  // "4 of 5 requests": the collectors' own noun when every item is the same
  // kind of thing, else the generic "items".
  const nounKinds = new Set(nouns.map((noun) => (noun ? `${noun.singular}|${noun.plural}` : "")));
  const sharedNoun = nouns.length > 0 && nounKinds.size === 1 ? nouns[0] : undefined;
  const count = `${failing} of ${countLabel({
    count: total,
    singular: sharedNoun?.singular ?? "item",
    plural: sharedNoun?.plural ?? "items",
  })}`;
  const nameOf = (entryId: string) => clip({ text: itemById.get(entryId)?.label ?? "", max: 80 });

  if (failing === 0) {
    return explanationHeadline
      ? say({
          key: "headlineGeneric",
          params: { check, reason: clip({ text: explanationHeadline, max: 300 }) },
        })
      : say({ key: "headlineBare", params: { check } });
  }

  // Only transport failures: the probe could not complete.
  if (groups.length === 0) {
    if (failing === 1 && total === 1) {
      return say({
        key: "headlineDown",
        params: { check, reason: clip({ text: itemErrorText(erroredItems[0] ?? {}), max: 300 }) },
      });
    }
    return say({ key: "headlineDownMany", params: { check, count } });
  }

  const phrases = new Set(groups.map((group) => group.symptomPhrase ?? ""));
  const onlyPhrase = phrases.size === 1 && erroredItems.length === 0 ? [...phrases][0] : undefined;
  if (onlyPhrase) {
    if (total === 1) return say({ key: "headlineSingle", params: { check, symptom: onlyPhrase } });
    if (failing === 1) {
      return say({
        key: "headlineOneOfMany",
        params: { check, item: nameOf([...failingIds][0] ?? ""), symptom: onlyPhrase },
      });
    }
    return say({ key: "headlineSomeOfMany", params: { check, count, symptom: onlyPhrase } });
  }

  if (failing === 1 && total === 1) {
    const first = groups.find((group) => group.symptomPhrase !== undefined);
    if (first?.symptomPhrase) {
      const more = groups.length + erroredItems.length - 1;
      if (more > 0) {
        return say({ key: "headlineMixedSingle", params: { check, symptom: first.symptomPhrase, more } });
      }
      return say({ key: "headlineSingle", params: { check, symptom: first.symptomPhrase } });
    }
  }
  if (failing === 1) {
    return say({ key: "headlineMixedOne", params: { check, item: nameOf([...failingIds][0] ?? "") } });
  }
  return say({ key: "headlineMixedMany", params: { check, count } });
}

/** Where to look: the check (subject and next step) and, when the run was stored, the run. */
export function linksOf({
  checkName,
  configurationId,
  systemId,
  runId,
  contributedLinks = [],
}: {
  checkName: string;
  configurationId: string;
  systemId: string;
  runId?: string;
  contributedLinks?: ReadonlyArray<HealthStoryLink>;
}): StoryLinkInput[] {
  // ONE primary next step: the first contributed one (a stream check leads with
  // "Open stream"), else the check. Any further primary reads as related.
  const contributedPrimary = contributedLinks.findIndex((link) => link.role === "primary");
  const check = {
    namespace: HEALTH_STORY_LINK_NAMESPACE,
    kindId: HEALTH_STORY_LINK_KINDS.check,
    resourceType: healthCheckResourceTypes.configuration,
    resourceId: configurationId,
  };
  const links: StoryLinkInput[] = [
    {
      ...check,
      label: say({ key: "problemStoryCheckName", params: { name: clip({ text: checkName, max: 120 }) } }),
      role: "subject",
    },
    {
      ...check,
      label: say({ key: "problemStoryOpenCheck" }),
      role: contributedPrimary === -1 ? "primary" : "related",
    },
    ...contributedLinks.map((link, index) => ({
      ...link,
      role: link.role === "primary" && index !== contributedPrimary ? ("related" as const) : link.role,
    })),
    catalogSystemStoryLink({ systemId, role: "related" }),
  ];
  if (runId) {
    links.push({
      namespace: HEALTH_STORY_LINK_NAMESPACE,
      kindId: HEALTH_STORY_LINK_KINDS.run,
      resourceType: HEALTH_RUN_LINK_RESOURCE_TYPE,
      resourceId: healthRunLinkId({ configurationId, systemId, runId }),
      label: say({ key: "problemStoryOpenRun" }),
      role: "related",
    });
  }
  return links;
}

/**
 * The story links the check's strategy and collectors contribute (their
 * `storyLinks` hooks), de-duplicated by target. A hook that throws is skipped:
 * a story must never fail to build because one plugin's hook did.
 */
export function collectContributedLinks({
  strategy,
  strategyConfig,
  entries,
  collectorRegistry,
}: {
  strategy: { storyLinks?(params: { config: Record<string, unknown> }): HealthStoryLink[] } | undefined;
  strategyConfig: Record<string, unknown>;
  entries: ReadonlyArray<{ collectorId: string; config: unknown }>;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
}): HealthStoryLink[] {
  const found: HealthStoryLink[] = [];
  const attempt = (read: () => HealthStoryLink[] | undefined) => {
    try {
      found.push(...(read() ?? []));
    } catch {
      // A broken hook contributes nothing.
    }
  };
  attempt(() => strategy?.storyLinks?.({ config: strategyConfig }));
  for (const entry of entries) {
    const collector = collectorRegistry.getCollector(entry.collectorId)?.collector;
    const config =
      typeof entry.config === "object" && entry.config !== null
        ? (entry.config as Record<string, unknown>)
        : {};
    attempt(() => collector?.storyLinks?.({ config, strategyConfig }));
  }
  const seen = new Set<string>();
  return found.filter((link) => {
    const key = `${link.namespace}|${link.kindId}|${link.resourceId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
