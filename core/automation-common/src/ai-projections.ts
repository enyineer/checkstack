import { z } from "zod";
import { runHasStarted } from "./run-result";
import { RunStatusSchema } from "./schemas";

/**
 * Model-facing lean shapes for the automation read tools (see the contract
 * `ai.projectResult`). The tool still re-enters the real procedure as the
 * principal and gets the FULL output; these mappers only trim the shape that
 * enters the model's context window. Every mapper is defensive: on an
 * unexpected shape the output is returned unchanged.
 */

const DefinitionShape = z
  .object({
    triggers: z.array(z.unknown()).optional(),
    actions: z.array(z.unknown()).optional(),
  })
  .passthrough();

const ListItemShape = z
  .object({ id: z.string(), definition: DefinitionShape.optional() })
  .passthrough();

const ListShape = z.object({ items: z.array(ListItemShape) }).passthrough();

function summarizeDefinition({
  definition,
}: {
  definition: z.infer<typeof DefinitionShape> | undefined;
}) {
  if (!definition) return;
  const triggerEvents = (definition.triggers ?? []).flatMap((trigger) => {
    const parsed = z.object({ event: z.string() }).safeParse(trigger);
    return parsed.success ? [parsed.data.event] : [];
  });
  return {
    triggers: triggerEvents,
    triggerCount: definition.triggers?.length ?? 0,
    actionCount: definition.actions?.length ?? 0,
  };
}

/**
 * Project a `listAutomations` result: drop each automation's full definition
 * (use `getAutomation` for it) and keep a short summary of its triggers.
 */
export function projectAutomationListForModel(output: unknown): unknown {
  const parsed = ListShape.safeParse(output);
  if (!parsed.success) return output;
  return {
    ...parsed.data,
    items: parsed.data.items.map(({ definition, ...rest }) => ({
      ...rest,
      definitionSummary: summarizeDefinition({ definition }),
    })),
  };
}

const TemplateListShape = z
  .object({
    items: z.array(
      z
        .object({ id: z.string(), definition: z.unknown().optional() })
        .passthrough(),
    ),
  })
  .passthrough();

/** Project `listAutomationTemplates`: drop each template's full definition. */
export function projectAutomationTemplatesForModel(output: unknown): unknown {
  const parsed = TemplateListShape.safeParse(output);
  if (!parsed.success) return output;
  return {
    ...parsed.data,
    items: parsed.data.items.map(({ definition: _definition, ...rest }) => rest),
  };
}

const MigrationFailureListShape = z
  .object({
    items: z.array(
      z
        .object({ id: z.string(), providerConfig: z.unknown().optional() })
        .passthrough(),
    ),
  })
  .passthrough();

/**
 * Project `listMigrationFailures`: drop the raw legacy `providerConfig`, which
 * can hold credentials (auth headers, tokens) and never needs to reach a model.
 */
export function projectMigrationFailuresForModel(output: unknown): unknown {
  const parsed = MigrationFailureListShape.safeParse(output);
  if (!parsed.success) return output;
  return {
    ...parsed.data,
    items: parsed.data.items.map(
      ({ providerConfig: _providerConfig, ...rest }) => rest,
    ),
  };
}

const RunShape = z
  .object({
    status: RunStatusSchema,
    startedAt: z.coerce.date(),
    queuedAt: z.coerce.date().optional(),
  })
  .passthrough();

/**
 * A run that never started keeps only `queuedAt`: its `startedAt` is when its
 * event arrived, which a model would report as the time it ran.
 */
function leanRun(run: unknown): unknown {
  const parsed = RunShape.safeParse(run);
  if (!parsed.success || runHasStarted(parsed.data)) return run;
  const { startedAt: _startedAt, ...rest } = z.record(z.string(), z.unknown()).parse(run);
  return rest;
}

const RunListShape = z.object({ items: z.array(z.unknown()) }).passthrough();
const SingleRunShape = z.object({ run: z.unknown() }).passthrough();
const SystemRunsShape = z
  .object({
    automations: z.array(z.object({ runs: z.array(z.unknown()) }).passthrough()),
  })
  .passthrough();

/** Project `listRuns`: no start time for a run that has not started. */
export function projectRunListForModel(output: unknown): unknown {
  const parsed = RunListShape.safeParse(output);
  if (!parsed.success) return output;
  return { ...parsed.data, items: parsed.data.items.map((run) => leanRun(run)) };
}

/** Project `getRun`: no start time for a run that has not started. */
export function projectRunForModel(output: unknown): unknown {
  const parsed = SingleRunShape.safeParse(output);
  if (!parsed.success) return output;
  return { ...parsed.data, run: leanRun(parsed.data.run) };
}

/** Project `listRunsForSystem`: no start time for a run that has not started. */
export function projectSystemRunsForModel(output: unknown): unknown {
  const parsed = SystemRunsShape.safeParse(output);
  if (!parsed.success) return output;
  return {
    ...parsed.data,
    automations: parsed.data.automations.map((automation) => ({
      ...automation,
      runs: automation.runs.map((run) => leanRun(run)),
    })),
  };
}
