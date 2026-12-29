import { parse as parseYaml, parseDocument } from "yaml";
import { z } from "zod";
import { extractErrorMessage } from "@checkstack/common";
import {
  AutomationModeSchema,
  ConcurrencyScopeSchema,
  type AutomationDefinition,
} from "@checkstack/automation-common";

/**
 * The structure the visual editor needs to render a definition: a mapping
 * whose list sections really are lists. Deliberately loose on everything else
 * - semantic problems (an unknown action type, a missing name) render in the
 * visual editor as validation issues; only a wrong SHAPE would crash it.
 */
const EditableDefinitionShape = z
  .object({
    triggers: z.array(z.unknown()),
    conditions: z.array(z.unknown()).optional(),
    actions: z.array(z.unknown()).optional(),
  })
  .passthrough();

export type ParsedYamlDefinition =
  | { ok: true; definition: AutomationDefinition }
  | { ok: false; error: Error };

/**
 * Parse the YAML tab's text into a definition the visual editor can render.
 * Fails on a syntax error AND on text that parses to the wrong shape (e.g. a
 * half-typed `:` parses to `{ "": null }`), so the caller never hands the
 * editor an object without its `triggers` / `conditions` / `actions` lists.
 */
export function parseYamlDefinition({
  yamlText,
}: {
  yamlText: string;
}): ParsedYamlDefinition {
  let raw: unknown;
  try {
    raw = parseYaml(yamlText);
  } catch (error) {
    return { ok: false, error: new Error(extractErrorMessage(error)) };
  }
  const shape = EditableDefinitionShape.safeParse(raw);
  if (!shape.success) {
    return {
      ok: false,
      error: new Error(
        "The YAML must be a mapping with a `triggers` list (and `conditions` / `actions` lists when present).",
      ),
    };
  }
  const definition = {
    ...shape.data,
    conditions: shape.data.conditions ?? [],
    actions: shape.data.actions ?? [],
  } as AutomationDefinition;
  return { ok: true, definition };
}

/** The settings of the "Advanced" card, which is there in both modes. */
export type RunSettings = Pick<
  AutomationDefinition,
  "mode" | "concurrency_scope" | "max_runs"
>;

/**
 * The run settings of a definition that may come from half-written YAML: one
 * that is missing or not valid shows as its default (the validator names it).
 */
export function runSettingsOf(definition: AutomationDefinition): RunSettings {
  const { mode, concurrency_scope, max_runs } = definition;
  return {
    mode: AutomationModeSchema.safeParse(mode).data ?? "single",
    concurrency_scope: ConcurrencyScopeSchema.safeParse(concurrency_scope).data ?? "automation",
    max_runs: z.number().safeParse(max_runs).data ?? 10,
  };
}

/** The YAML text with these settings written into it; comments stay. */
export function withRunSettings({
  yamlText,
  settings,
}: {
  yamlText: string;
  settings: Partial<RunSettings>;
}): string {
  const document = parseDocument(yamlText);
  for (const [key, value] of Object.entries(settings)) document.set(key, value);
  return document.toString();
}
