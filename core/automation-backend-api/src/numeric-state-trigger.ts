import { z } from "zod";
import { Versioned, type Hook } from "@checkstack/common";
import type { Text } from "@checkstack/common";
import type { PluginIcon } from "@checkstack/common";
import {
  defineTrigger,
  type DefinedTriggerOf,
  type TriggerDefinition,
} from "./action-types";
import { matchesThreshold } from "./numeric";

/**
 * The per-automation config of a numeric-state trigger: which numeric field of
 * the event to watch and the bound(s) it must cross.
 */
export const numericStateConfigSchema = z
  .object({
    field: z
      .string()
      .min(1)
      .max(500)
      .describe("Numeric field of the event to watch."),
    above: z
      .number()
      .min(-1e12)
      .max(1e12)
      .optional()
      .describe("Fire when the field is strictly greater than this."),
    below: z
      .number()
      .min(-1e12)
      .max(1e12)
      .optional()
      .describe("Fire when the field is strictly less than this."),
  })
  .refine((c) => c.above !== undefined || c.below !== undefined, {
    message:
      "A numeric-state trigger requires at least one of `above` / `below`",
  });

export type NumericStateConfig = z.infer<typeof numericStateConfigSchema>;

/**
 * The fields a numeric-state trigger adds to its payload: the watched field
 * path and the value that crossed the threshold. Spread
 * {@link numericStatePayloadFields} into the trigger's payload schema.
 */
export const numericStatePayloadFields = {
  field: z
    .string()
    .optional()
    .describe("The watched field path (this automation's `field`)."),
  value: z
    .number()
    .optional()
    .describe("The numeric value that crossed the threshold."),
};

export interface NumericStatePayloadFields {
  field?: string;
  value?: number;
}

export interface DefineNumericStateTriggerInput<
  TPayload extends NumericStatePayloadFields,
> {
  /** Local trigger id (qualified with the registering plugin's id). */
  id: string;
  label: Text;
  description?: Text;
  category: string;
  icon?: PluginIcon;
  /** The hook whose emissions the threshold gate is evaluated against. */
  hook: Hook<NoInfer<TPayload>>;
  /** Payload schema; must include {@link numericStatePayloadFields}. */
  payloadSchema: z.ZodType<TPayload>;
  /**
   * Read the numeric value at `field` out of the payload; `null` when the
   * field is absent or not numeric (the trigger then does not fire).
   */
  readField(args: { payload: TPayload; field: string }): number | null;
  /**
   * Why `field` can never be read from this trigger's payload, or `undefined`
   * when it can. Shown when an automation is saved, so a misspelled or
   * unsupported field is refused instead of saving a trigger that never fires.
   */
  describeInvalidField?(args: { field: string }): string | undefined;
  /** The durable lookup key the event is about (see `TriggerDefinition.contextKey`). */
  contextKey?: TriggerDefinition<TPayload, NumericStateConfig>["contextKey"];
  contextKeyLabel?: Text;
  /** What the service account must be able to read (see `TriggerDefinition.reads`). */
  reads?: TriggerDefinition<TPayload, NumericStateConfig>["reads"];
  /** What the account sees of the payload (see `TriggerDefinition.visiblePayload`). */
  visiblePayload?: TriggerDefinition<TPayload, NumericStateConfig>["visiblePayload"];
  /** Former qualified ids that still resolve to this trigger. */
  aliases?: readonly string[];
}

/**
 * Define a numeric threshold trigger over any hook: fires when a numeric field
 * of the event crosses an `above` / `below` bound. The domain plugin that owns
 * the hook contributes it (health checks contribute `healthcheck.numeric_state`
 * over `healthcheck.check.completed`); the platform names no domain hook.
 * Level-triggered: it fires on every event whose field is past the threshold;
 * pair it with `for:` for a sustained threshold.
 */
export function defineNumericStateTrigger<
  TPayload extends NumericStatePayloadFields,
>({
  id,
  label,
  description,
  category,
  icon,
  hook,
  payloadSchema,
  readField,
  describeInvalidField,
  contextKey,
  contextKeyLabel,
  reads,
  visiblePayload,
  aliases,
}: DefineNumericStateTriggerInput<TPayload>): DefinedTriggerOf<
  TPayload,
  NumericStateConfig
> {
  return defineTrigger<TPayload, NumericStateConfig>({
    id,
    label,
    description,
    category,
    icon,
    payloadSchema,
    config: new Versioned({ version: 1, schema: numericStateConfigSchema }),
    hook,
    contextKey,
    contextKeyLabel,
    reads,
    visiblePayload,
    aliases,
    validateConfig: ({ config }) => {
      const message = describeInvalidField?.({ field: config.field });
      return message === undefined ? [] : [{ path: ["field"], message }];
    },
    evaluateConfig: ({ payload, config }) =>
      matchesThreshold({
        value: readField({ payload, field: config.field }),
        above: config.above,
        below: config.below,
      }),
    // The run's payload names the watched field and the value that crossed.
    projectPayload: ({ payload, config }) => {
      const value = readField({ payload, field: config.field });
      return {
        ...payload,
        field: config.field,
        ...(value === null ? {} : { value }),
      };
    },
  });
}
