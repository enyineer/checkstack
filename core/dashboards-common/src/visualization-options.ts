import { z } from "zod";

// Thresholds and option schemas of the built-in visualizations. Pure zod, so
// the backend can validate AI-drafted panels against the same schemas the
// frontend renders with.

/**
 * Status colours a threshold step may use. Stored values are kept for old
 * panels; they render on the Porcelain status scale: ok = up, warn =
 * degraded, down = down, and info / muted (and the legacy ink value) render
 * neutral, without a status.
 */
export const ThresholdColorSchema = z
  .enum(["ok", "warn", "down", "info", "primary", "muted"])
  .describe(
    "Status colour of the band: ok = up (healthy), warn = degraded, down = down. Use muted for a neutral band with no status; info and the remaining values also render neutral.",
  );
export type ThresholdColor = z.infer<typeof ThresholdColorSchema>;

export const ThresholdStepSchema = z.object({
  value: z.number(),
  color: ThresholdColorSchema,
});
export type ThresholdStep = z.infer<typeof ThresholdStepSchema>;

/**
 * Grafana-style thresholds: `base` applies below the first step; each step
 * applies from its value upward. `mode: "none"` disables coloring.
 */
export const ThresholdsSchema = z.object({
  mode: z.enum(["none", "absolute"]).default("none"),
  base: ThresholdColorSchema.default("ok"),
  steps: z.array(ThresholdStepSchema).max(10).default([]),
});
export type Thresholds = z.infer<typeof ThresholdsSchema>;

export const DEFAULT_THRESHOLDS: Thresholds = {
  mode: "none",
  base: "ok",
  steps: [],
};


/**
 * Option schemas of the built-in visualizations. Panels store options as an
 * opaque record; each visualization parses its own slice with these schemas
 * (every field defaulted), so old or partial panels always render.
 */

const ReducerSchema = z
  .enum(["last", "first", "mean", "min", "max", "sum", "count"])
  .default("last");
const UnitSchema = z.string().max(32).default("none");
const DecimalsSchema = z.number().int().min(0).max(6).optional();

export const TimeSeriesOptionsSchema = z.object({
  style: z.enum(["line", "area", "bars"]).default("area"),
  stacked: z.boolean().default(false),
  unit: UnitSchema,
  decimals: DecimalsSchema,
  min: z.number().optional(),
  max: z.number().optional(),
  legend: z.enum(["bottom", "right", "hidden"]).default("bottom"),
  legendValues: z.boolean().default(true),
  lineWidth: z.number().min(1).max(4).default(2),
  fillOpacity: z.number().min(0).max(100).default(18),
  connectNulls: z.boolean().default(false),
  thresholds: ThresholdsSchema.default({ mode: "none", base: "ok", steps: [] }),
  thresholdDisplay: z.enum(["off", "line", "area"]).default("line"),
});
export type TimeSeriesOptions = z.infer<typeof TimeSeriesOptionsSchema>;

export const StatOptionsSchema = z.object({
  reducer: ReducerSchema,
  unit: UnitSchema,
  decimals: DecimalsSchema,
  colorMode: z.enum(["value", "background", "none"]).default("value"),
  graphMode: z.enum(["area", "none"]).default("area"),
  thresholds: ThresholdsSchema.default({ mode: "none", base: "ok", steps: [] }),
});
export type StatOptions = z.infer<typeof StatOptionsSchema>;

export const GaugeOptionsSchema = z.object({
  reducer: ReducerSchema,
  unit: UnitSchema,
  decimals: DecimalsSchema,
  min: z.number().default(0),
  max: z.number().default(100),
  thresholds: ThresholdsSchema.default({
    mode: "absolute",
    base: "ok",
    steps: [
      { value: 70, color: "warn" },
      { value: 90, color: "down" },
    ],
  }),
});
export type GaugeOptions = z.infer<typeof GaugeOptionsSchema>;

export const BarGaugeOptionsSchema = z.object({
  reducer: ReducerSchema,
  unit: UnitSchema,
  decimals: DecimalsSchema,
  min: z.number().default(0),
  /** Unset = the largest value across bars. */
  max: z.number().optional(),
  // "gradient" is the stored id of the SEGMENTED display (one flat segment
  // per threshold band); the id is kept so existing panels stay valid.
  displayMode: z
    .enum(["gradient", "basic"])
    .default("gradient")
    .describe(
      "Bar style. The default draws segmented bars: one flat segment per threshold band the value crosses. 'basic' draws one solid bar in the value's status colour.",
    ),
  sort: z.enum(["none", "desc", "asc"]).default("desc"),
  thresholds: ThresholdsSchema.default({ mode: "none", base: "ok", steps: [] }),
});
export type BarGaugeOptions = z.infer<typeof BarGaugeOptionsSchema>;

export const TableOptionsSchema = z.object({
  reducer: ReducerSchema,
  unit: UnitSchema,
  decimals: DecimalsSchema,
  showHeader: z.boolean().default(true),
});
export type TableOptions = z.infer<typeof TableOptionsSchema>;

export const LogsOptionsSchema = z.object({
  showTime: z.boolean().default(true),
  wrapLines: z.boolean().default(false),
  sortOrder: z.enum(["desc", "asc"]).default("desc"),
});
export type LogsOptions = z.infer<typeof LogsOptionsSchema>;

export const StatusOptionsSchema = z.object({
  layout: z.enum(["grid", "list"]).default("grid"),
  /** Hide healthy rows (show only what needs attention). */
  problemsOnly: z.boolean().default(false),
});
export type StatusOptions = z.infer<typeof StatusOptionsSchema>;

export const TextOptionsSchema = z.object({
  markdown: z.string().max(20_000).default(""),
});
export type TextOptions = z.infer<typeof TextOptionsSchema>;

export const SectionOptionsSchema = z.object({
  /** Heading size. */
  size: z.enum(["sm", "md", "lg"]).default("md"),
  align: z.enum(["left", "center"]).default("left"),
  /** Draw a rule under the heading. */
  rule: z.boolean().default(true),
});
export type SectionOptions = z.infer<typeof SectionOptionsSchema>;

export const DividerOptionsSchema = z.object({
  style: z.enum(["solid", "dashed", "dotted"]).default("solid"),
  /** Emphasis of the line: subtle border color or the accent color. */
  tone: z.enum(["subtle", "accent"]).default("subtle"),
});
export type DividerOptions = z.infer<typeof DividerOptionsSchema>;

/** Parse options with a schema; falls back to all-defaults on bad input. */
export function parseOptions<T>({
  schema,
  options,
}: {
  schema: z.ZodType<T>;
  options: Record<string, unknown>;
}): T {
  const parsed = schema.safeParse(options);
  if (parsed.success) return parsed.data;
  return schema.parse({});
}
