import { z } from "zod";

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
