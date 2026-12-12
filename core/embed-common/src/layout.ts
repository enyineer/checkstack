import { z } from "zod";

import type { DataBinding, ThresholdTone } from "./data-binding";
import {
  dataBindingSchema,
  thresholdToneSchema,
} from "./data-binding";
import { WIDGET_DATA_LIMITS, WIDGET_LAYOUT_LIMITS, WIDGET_LAYOUT_VERSION, measureWidgetLayout } from "./limits";
import { widgetLinkUrlSchema } from "./links";
import type {
  WidgetAccent,
  WidgetAlignment,
  WidgetDensity,
  WidgetEmphasis,
  WidgetSize,
  WidgetTone,
} from "./tokens";
import {
  widgetAccentSchema,
  widgetAlignmentSchema,
  widgetDensitySchema,
  widgetEmphasisSchema,
  widgetSizeSchema,
  widgetToneSchema,
} from "./tokens";

/**
 * The versioned widget LAYOUT vocabulary.
 *
 * A widget is DATA, not code: a layout is a JSON tree of layout primitives and
 * elements, validated by this schema, served by Checkstack and rendered by the
 * host with its own components. There is deliberately no raw CSS, HTML or JS,
 * and no colour literal: every visual choice is a semantic token
 * ({@link ./tokens}). Bindings point at the widget's own data source, resolved
 * server-side and bounded by the widget's DTO allow-list.
 *
 * This is the frozen contract P1: it is converted to JSON Schema, pinned by a
 * sha256 and copied by the host (`core/embed-common/generated/`).
 */

const boundedText = ({ max }: { max: number }) => z.string().min(1).max(max);

// ─────────────────────────────────────────────────────────────────────────────
// The node types (the single shape the schema and every consumer agree on)
// ─────────────────────────────────────────────────────────────────────────────

/** Visual props every element may carry, regardless of its `type`. */
export interface WidgetElementProps {
  size?: WidgetSize;
  emphasis?: WidgetEmphasis;
  accent?: WidgetAccent;
  alignment?: WidgetAlignment;
  tone?: WidgetTone;
}

export interface StatElement extends WidgetElementProps {
  type: "stat";
  label: string;
  value: DataBinding;
  unit?: string;
  thresholds?: ThresholdTone;
}
export interface BigNumberElement extends WidgetElementProps {
  type: "bigNumber";
  value: DataBinding;
  label?: string;
  unit?: string;
  thresholds?: ThresholdTone;
}
export interface BadgeElement extends WidgetElementProps {
  type: "badge";
  text: string;
}
export interface StatusDotElement extends WidgetElementProps {
  type: "statusDot";
  tone: WidgetTone;
  label?: string;
}
export interface IconElement extends WidgetElementProps {
  type: "icon";
  name: string;
}
export interface TextElement extends WidgetElementProps {
  type: "text";
  markdown: string;
}
export interface KeyValueElement extends WidgetElementProps {
  type: "keyValue";
  items: Array<{ key: string; value: DataBinding; tone?: WidgetTone }>;
}
export interface ListElement extends WidgetElementProps {
  type: "list";
  items: DataBinding;
  maxItems?: number;
}
export interface TableElement extends WidgetElementProps {
  type: "table";
  columns: Array<{
    key: string;
    label: string;
    format?: string;
    alignment?: WidgetAlignment;
  }>;
  rows: DataBinding;
  maxRows?: number;
}
export interface ProgressElement extends WidgetElementProps {
  type: "progress";
  value: DataBinding;
  max?: DataBinding;
  label?: string;
  thresholds?: ThresholdTone;
}
export interface SparklineElement extends WidgetElementProps {
  type: "sparkline";
  data: DataBinding;
}
export interface TimeSeriesElement extends WidgetElementProps {
  type: "timeSeries";
  data: DataBinding;
  series?: Array<{ key: string; label: string; tone?: WidgetTone }>;
}
export interface BarElement extends WidgetElementProps {
  type: "bar";
  data: DataBinding;
}
export interface HeatStripElement extends WidgetElementProps {
  type: "heatStrip";
  data: DataBinding;
  scale?: WidgetTone[];
}
export interface LinkElement extends WidgetElementProps {
  type: "link";
  text: string;
  href: string;
}

export type WidgetLayoutElement =
  | StatElement
  | BigNumberElement
  | BadgeElement
  | StatusDotElement
  | IconElement
  | TextElement
  | KeyValueElement
  | ListElement
  | TableElement
  | ProgressElement
  | SparklineElement
  | TimeSeriesElement
  | BarElement
  | HeatStripElement
  | LinkElement;

/** Layout props every container may carry. */
export interface WidgetLayoutProps {
  density?: WidgetDensity;
  accent?: WidgetAccent;
}

export interface StackNode extends WidgetLayoutProps {
  type: "stack";
  children: WidgetLayoutNode[];
}
export interface RowNode extends WidgetLayoutProps {
  type: "row";
  children: WidgetLayoutNode[];
  wrap?: boolean;
}
export interface ColumnsNode extends WidgetLayoutProps {
  type: "columns";
  columns: Array<{ width?: number; children: WidgetLayoutNode[] }>;
}
export interface GridNode extends WidgetLayoutProps {
  type: "grid";
  columns: number;
  children: WidgetLayoutNode[];
}
export interface SectionNode extends WidgetLayoutProps {
  type: "section";
  title: string;
  description?: string;
  collapsible?: boolean;
  children: WidgetLayoutNode[];
}
export interface DividerNode {
  type: "divider";
  label?: string;
}

export type WidgetLayoutContainer =
  | StackNode
  | RowNode
  | ColumnsNode
  | GridNode
  | SectionNode
  | DividerNode;

/** One node of a widget layout: a layout primitive (container) or an element. */
export type WidgetLayoutNode = WidgetLayoutElement | WidgetLayoutContainer;

// ─────────────────────────────────────────────────────────────────────────────
// Schemas
// ─────────────────────────────────────────────────────────────────────────────

const elementCommonFields = {
  size: widgetSizeSchema.optional().describe("Size step from the host scale."),
  emphasis: widgetEmphasisSchema.optional().describe("Relative emphasis."),
  accent: widgetAccentSchema.optional().describe("Semantic accent token."),
  alignment: widgetAlignmentSchema.optional().describe("Content alignment."),
  tone: widgetToneSchema.optional().describe("Semantic status tone."),
};

const statElementSchema = z.object({
  type: z.literal("stat"),
  label: boundedText({ max: WIDGET_DATA_LIMITS.maxLabelLength }),
  value: dataBindingSchema,
  unit: boundedText({ max: 32 }).optional(),
  thresholds: thresholdToneSchema.optional(),
  ...elementCommonFields,
});

const bigNumberElementSchema = z.object({
  type: z.literal("bigNumber"),
  value: dataBindingSchema,
  label: boundedText({ max: WIDGET_DATA_LIMITS.maxLabelLength }).optional(),
  unit: boundedText({ max: 32 }).optional(),
  thresholds: thresholdToneSchema.optional(),
  ...elementCommonFields,
});

const badgeElementSchema = z.object({
  type: z.literal("badge"),
  text: boundedText({ max: WIDGET_DATA_LIMITS.maxTextLength }),
  ...elementCommonFields,
});

const statusDotElementSchema = z.object({
  type: z.literal("statusDot"),
  label: boundedText({ max: WIDGET_DATA_LIMITS.maxLabelLength }).optional(),
  ...elementCommonFields,
  tone: widgetToneSchema.describe("The status tone the dot renders."),
});

const iconElementSchema = z.object({
  type: z.literal("icon"),
  name: boundedText({ max: 64 }).describe("Icon name from the host's icon set."),
  ...elementCommonFields,
});

const textElementSchema = z.object({
  type: z.literal("text"),
  markdown: boundedText({ max: WIDGET_DATA_LIMITS.maxMarkdownLength }).describe(
    "Sanitised markdown (no raw HTML).",
  ),
  ...elementCommonFields,
});

const keyValueElementSchema = z.object({
  type: z.literal("keyValue"),
  items: z
    .array(
      z.object({
        key: boundedText({ max: WIDGET_DATA_LIMITS.maxLabelLength }),
        value: dataBindingSchema,
        tone: widgetToneSchema.optional(),
      }),
    )
    .min(1)
    .max(WIDGET_DATA_LIMITS.maxArrayItems),
  ...elementCommonFields,
});

const listElementSchema = z.object({
  type: z.literal("list"),
  items: dataBindingSchema.describe("Binding to an array of `{ title, subtitle?, tone?, href? }`."),
  maxItems: z.number().int().min(1).max(50).optional(),
  ...elementCommonFields,
});

const tableElementSchema = z.object({
  type: z.literal("table"),
  columns: z
    .array(
      z.object({
        key: boundedText({ max: WIDGET_DATA_LIMITS.maxPathLength }),
        label: boundedText({ max: WIDGET_DATA_LIMITS.maxLabelLength }),
        format: z.string().max(64).optional(),
        alignment: widgetAlignmentSchema.optional(),
      }),
    )
    .min(1)
    .max(WIDGET_LAYOUT_LIMITS.maxColumns),
  rows: dataBindingSchema,
  maxRows: z.number().int().min(1).max(50).optional(),
  ...elementCommonFields,
});

const progressElementSchema = z.object({
  type: z.literal("progress"),
  value: dataBindingSchema,
  max: dataBindingSchema.optional(),
  label: boundedText({ max: WIDGET_DATA_LIMITS.maxLabelLength }).optional(),
  thresholds: thresholdToneSchema.optional(),
  ...elementCommonFields,
});

const sparklineElementSchema = z.object({
  type: z.literal("sparkline"),
  data: dataBindingSchema.describe("Binding to an array of numbers, oldest first."),
  ...elementCommonFields,
});

const timeSeriesElementSchema = z.object({
  type: z.literal("timeSeries"),
  data: dataBindingSchema.describe("Binding to a series of `{ at, value }` points."),
  series: z
    .array(
      z.object({
        key: boundedText({ max: WIDGET_DATA_LIMITS.maxPathLength }),
        label: boundedText({ max: WIDGET_DATA_LIMITS.maxLabelLength }),
        tone: widgetToneSchema.optional(),
      }),
    )
    .max(8)
    .optional(),
  ...elementCommonFields,
});

const barElementSchema = z.object({
  type: z.literal("bar"),
  data: dataBindingSchema.describe("Binding to a list of `{ label, value, tone? }` bars."),
  ...elementCommonFields,
});

const heatStripElementSchema = z.object({
  type: z.literal("heatStrip"),
  data: dataBindingSchema.describe("Binding to a list of `{ label, value }` cells."),
  scale: z.array(widgetToneSchema).min(2).max(5).optional().describe("Tone scale, low to high."),
  ...elementCommonFields,
});

const linkElementSchema = z.object({
  type: z.literal("link"),
  text: boundedText({ max: WIDGET_DATA_LIMITS.maxLabelLength }),
  href: widgetLinkUrlSchema,
  ...elementCommonFields,
});

/** Every element schema, keyed by its `type`. */
export const widgetElementSchemas = {
  stat: statElementSchema,
  bigNumber: bigNumberElementSchema,
  badge: badgeElementSchema,
  statusDot: statusDotElementSchema,
  icon: iconElementSchema,
  text: textElementSchema,
  keyValue: keyValueElementSchema,
  list: listElementSchema,
  table: tableElementSchema,
  progress: progressElementSchema,
  sparkline: sparklineElementSchema,
  timeSeries: timeSeriesElementSchema,
  bar: barElementSchema,
  heatStrip: heatStripElementSchema,
  link: linkElementSchema,
} as const;

export type WidgetElementType = keyof typeof widgetElementSchemas;

const layoutCommonFields = {
  density: widgetDensitySchema.optional(),
  accent: widgetAccentSchema.optional(),
};

const stackNodeSchema = z.object({
  type: z.literal("stack"),
  children: z.array(z.lazy(() => layoutNodeSchema)).max(WIDGET_LAYOUT_LIMITS.maxChildren),
  ...layoutCommonFields,
});

const rowNodeSchema = z.object({
  type: z.literal("row"),
  children: z.array(z.lazy(() => layoutNodeSchema)).max(WIDGET_LAYOUT_LIMITS.maxChildren),
  wrap: z.boolean().optional(),
  ...layoutCommonFields,
});

const columnsNodeSchema = z.object({
  type: z.literal("columns"),
  columns: z
    .array(
      z.object({
        width: z.number().int().min(1).max(WIDGET_LAYOUT_LIMITS.maxColumns).optional(),
        children: z.array(z.lazy(() => layoutNodeSchema)).max(WIDGET_LAYOUT_LIMITS.maxChildren),
      }),
    )
    .min(1)
    .max(WIDGET_LAYOUT_LIMITS.maxColumns),
  ...layoutCommonFields,
});

const gridNodeSchema = z.object({
  type: z.literal("grid"),
  columns: z.number().int().min(1).max(WIDGET_LAYOUT_LIMITS.maxColumns),
  children: z.array(z.lazy(() => layoutNodeSchema)).max(WIDGET_LAYOUT_LIMITS.maxChildren),
  ...layoutCommonFields,
});

const sectionNodeSchema = z.object({
  type: z.literal("section"),
  title: boundedText({ max: WIDGET_DATA_LIMITS.maxLabelLength }),
  description: boundedText({ max: WIDGET_DATA_LIMITS.maxTextLength }).optional(),
  collapsible: z.boolean().optional(),
  children: z.array(z.lazy(() => layoutNodeSchema)).max(WIDGET_LAYOUT_LIMITS.maxChildren),
  ...layoutCommonFields,
});

const dividerNodeSchema = z.object({
  type: z.literal("divider"),
  label: boundedText({ max: WIDGET_DATA_LIMITS.maxLabelLength }).optional(),
});

/** Every layout primitive schema, keyed by its `type`. */
export const widgetLayoutPrimitiveSchemas = {
  stack: stackNodeSchema,
  row: rowNodeSchema,
  columns: columnsNodeSchema,
  grid: gridNodeSchema,
  section: sectionNodeSchema,
  divider: dividerNodeSchema,
} as const;

export type WidgetLayoutPrimitiveType = keyof typeof widgetLayoutPrimitiveSchemas;

/**
 * The recursive layout node schema. Typed as {@link WidgetLayoutNode} so every
 * consumer is typed from the schema; `z.toJSONSchema` emits `$ref` / `$defs`
 * for the recursion.
 */
export const layoutNodeSchema: z.ZodType<WidgetLayoutNode> = z
  .lazy(() =>
    z.discriminatedUnion("type", [
      stackNodeSchema,
      rowNodeSchema,
      columnsNodeSchema,
      gridNodeSchema,
      sectionNodeSchema,
      dividerNodeSchema,
      statElementSchema,
      bigNumberElementSchema,
      badgeElementSchema,
      statusDotElementSchema,
      iconElementSchema,
      textElementSchema,
      keyValueElementSchema,
      listElementSchema,
      tableElementSchema,
      progressElementSchema,
      sparklineElementSchema,
      timeSeriesElementSchema,
      barElementSchema,
      heatStripElementSchema,
      linkElementSchema,
    ]),
  )
  .meta({ id: "WidgetLayoutNode" });

/** A state template: the empty / loading / error placeholder of a widget. */
export const widgetStateTemplateSchema = z.object({
  title: boundedText({ max: WIDGET_DATA_LIMITS.maxLabelLength }).optional(),
  text: boundedText({ max: WIDGET_DATA_LIMITS.maxTextLength }).optional(),
  tone: widgetToneSchema.optional(),
});
export type WidgetStateTemplate = z.infer<typeof widgetStateTemplateSchema>;

/**
 * The versioned widget layout: a schema version, one root node, and optional
 * empty / loading / error templates. Structural bounds (depth, node count) are
 * enforced here so an oversized tree is rejected at parse time.
 */
export const widgetLayoutSchema = z
  .object({
    version: z
      .literal(WIDGET_LAYOUT_VERSION)
      .describe(`The layout vocabulary version. Current: ${WIDGET_LAYOUT_VERSION}.`),
    root: layoutNodeSchema,
    empty: widgetStateTemplateSchema.optional(),
    loading: widgetStateTemplateSchema.optional(),
    error: widgetStateTemplateSchema.optional(),
  })
  .superRefine((layout, ctx) => {
    const size = measureWidgetLayout({ node: layout.root });
    if (size.depth > WIDGET_LAYOUT_LIMITS.maxDepth) {
      ctx.addIssue({
        code: "custom",
        path: ["root"],
        message: `Layout depth ${size.depth} exceeds the maximum of ${WIDGET_LAYOUT_LIMITS.maxDepth}.`,
      });
    }
    if (size.nodes > WIDGET_LAYOUT_LIMITS.maxNodes) {
      ctx.addIssue({
        code: "custom",
        path: ["root"],
        message: `Layout exceeds the maximum node count of ${WIDGET_LAYOUT_LIMITS.maxNodes} (found ${size.nodes}).`,
      });
    }
  });
export type WidgetLayout = z.infer<typeof widgetLayoutSchema>;
