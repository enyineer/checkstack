/**
 * The health check quick start (pure, DOM-free): which type chips it offers,
 * which fields it asks for, and the draft / create input it builds. The
 * dialog itself is `FirstCheckWizard.tsx`.
 */
import { validateAgainstJsonSchema, type JsonSchema } from "@checkstack/ui";
import type {
  CollectorDto,
  CreateHealthCheckConfiguration,
  HealthCheckStrategyDto,
  StrategyTemplateDto,
} from "@checkstack/healthcheck-common";
import type { QuickStartDraft } from "./editor/quick-start-draft";
import {
  DEFAULT_INTERVAL_SECONDS,
  deriveCheckName,
  seedEntry,
} from "./editor/editor-draft.logic";

/** One type chip: a featured strategy template. */
export interface QuickStartChoice {
  /** `<strategyId>:<templateId>`, unique across strategies. */
  key: string;
  strategy: HealthCheckStrategyDto;
  template: StrategyTemplateDto;
}

/**
 * The featured templates of every strategy, in `featured` order: the same
 * type chips the editor's create page shows first.
 */
export function quickStartChoices({
  strategies,
}: {
  strategies: ReadonlyArray<HealthCheckStrategyDto>;
}): QuickStartChoice[] {
  const choices: Array<QuickStartChoice & { order: number }> = [];
  for (const strategy of strategies) {
    for (const template of strategy.templates ?? []) {
      if (template.featured === undefined) continue;
      choices.push({
        key: `${strategy.id}:${template.id}`,
        strategy,
        template,
        order: template.featured,
      });
    }
  }
  return choices
    .toSorted((a, b) => a.order - b.order || a.template.label.localeCompare(b.template.label))
    .map(({ order: _order, ...choice }) => choice);
}

function asSchema(schema: Record<string, unknown> | undefined): JsonSchema | undefined {
  if (!schema || typeof schema !== "object") return undefined;
  return schema;
}

/**
 * A field the user must fill: required by the schema, without a default (zod
 * lists defaulted fields as required) and not already set by the template.
 */
function mustAsk({
  schema,
  key,
  prefilled,
}: {
  schema: JsonSchema;
  key: string;
  prefilled: Record<string, unknown>;
}): boolean {
  const property = schema.properties?.[key];
  if (!property || property.default !== undefined) return false;
  if (!(schema.required ?? []).includes(key)) return false;
  const preset = prefilled[key];
  return preset === undefined || preset === null || preset === "";
}

/**
 * The part of a config schema the quick start asks for: only its required
 * fields that have no default and that the template does not set. `undefined`
 * when there is nothing to ask.
 */
export function quickStartFieldsSchema({
  schema,
  prefilled = {},
}: {
  schema: Record<string, unknown> | undefined;
  prefilled?: Record<string, unknown>;
}): JsonSchema | undefined {
  const json = asSchema(schema);
  if (!json?.properties) return undefined;
  const keys = Object.keys(json.properties).filter((key) =>
    mustAsk({ schema: json, key, prefilled }),
  );
  if (keys.length === 0) return undefined;
  return {
    ...json,
    properties: Object.fromEntries(
      keys.map((key) => [key, json.properties?.[key] ?? {}]),
    ),
    required: keys,
  };
}

/**
 * The schema the server-side parse effectively applies: a defaulted field is
 * never missing (the server fills the default), so it is not required here.
 */
function withDefaultedFieldsOptional(schema: JsonSchema): JsonSchema {
  const required = (schema.required ?? []).filter(
    (key) => schema.properties?.[key]?.default === undefined,
  );
  return { ...schema, required };
}

/** The draft the quick start hands to the editor (and creates from). */
export function buildQuickStartDraft({
  choice,
  strategyValues,
  itemValues,
  systemId,
}: {
  choice: QuickStartChoice;
  /** What the user entered for the strategy's required fields. */
  strategyValues: Record<string, unknown>;
  /** What the user entered for the starter check item's required fields. */
  itemValues: Record<string, unknown>;
  systemId?: string;
}): QuickStartDraft {
  const [starter, ...rest] = choice.template.collectors;
  return {
    strategyId: choice.strategy.id,
    templateId: choice.template.id,
    config: { ...choice.template.config, ...strategyValues },
    collectors: [
      ...(starter
        ? [{ collectorId: starter.collectorId, config: { ...starter.config, ...itemValues } }]
        : []),
      ...rest.map((item) => ({ collectorId: item.collectorId, config: { ...item.config } })),
    ],
    ...(systemId ? { systemId } : {}),
  };
}

/** One problem that keeps "Create and start" from running. */
export interface QuickStartProblem {
  /** Which form it belongs to. */
  part: "strategy" | "item";
  path: string;
  message: string;
}

/**
 * Validate a quick-start draft against the full strategy and check item
 * schemas (the same JSON Schemas the server parses with).
 */
export function quickStartProblems({
  draft,
  strategy,
  collectorDefs,
}: {
  draft: QuickStartDraft;
  strategy: HealthCheckStrategyDto;
  collectorDefs: ReadonlyArray<CollectorDto>;
}): QuickStartProblem[] {
  const problems: QuickStartProblem[] = [];
  const strategySchema = asSchema(strategy.configSchema);
  if (strategySchema) {
    for (const problem of validateAgainstJsonSchema({
      schema: withDefaultedFieldsOptional(strategySchema),
      value: draft.config,
    })) {
      problems.push({ part: "strategy", path: problem.path, message: problem.message });
    }
  }
  for (const item of draft.collectors) {
    const def = collectorDefs.find((candidate) => candidate.id === item.collectorId);
    const schema = asSchema(def?.configSchema);
    if (!schema) continue;
    for (const problem of validateAgainstJsonSchema({
      schema: withDefaultedFieldsOptional(schema),
      value: item.config,
    })) {
      problems.push({ part: "item", path: problem.path, message: problem.message });
    }
  }
  return problems;
}

/**
 * Why "Create and start" cannot run yet, in words for the button's hint, or
 * `undefined` when it can. The button is always shown (the dialog's intro
 * promises it), so it says what is missing instead of appearing later.
 * Invalid fields are not a reason here: clicking lists every problem.
 */
export function createAndStartBlocker({
  hasType,
  systemId,
}: {
  hasType: boolean;
  systemId: string | undefined;
}): string | undefined {
  if (!hasType) return "Pick what to check first.";
  if (!systemId) return "Pick a system to create and start the check on it.";
  return undefined;
}

/**
 * The `createAndAssign` input for "Create and start": the draft's check with
 * each check item's declared default rules, named after its target.
 */
export function buildCreateAndAssignInput({
  draft,
  systemId,
  fallbackName,
  collectorDefs,
  newId,
}: {
  draft: QuickStartDraft;
  systemId: string;
  /** Used when the target yields no name (e.g. the template label). */
  fallbackName: string;
  collectorDefs: ReadonlyArray<CollectorDto>;
  newId: () => string;
}): {
  systemId: string;
  enabled: boolean;
  configuration: CreateHealthCheckConfiguration;
} {
  const name =
    draft.name?.trim() ||
    deriveCheckName({ strategyConfig: draft.config, collectors: draft.collectors }) ||
    fallbackName;
  return {
    systemId,
    enabled: true,
    configuration: {
      name,
      strategyId: draft.strategyId,
      config: draft.config,
      intervalSeconds: DEFAULT_INTERVAL_SECONDS,
      collectors: draft.collectors.map((item) =>
        seedEntry({
          collectorId: item.collectorId,
          config: item.config,
          collectorDefs,
          newId,
        }),
      ),
    },
  };
}
