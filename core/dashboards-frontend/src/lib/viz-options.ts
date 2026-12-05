/**
 * Option schemas of the built-in visualizations live in
 * `@checkstack/dashboards-common` so the backend (AI drafting) validates panels
 * against the same schemas; re-exported here for the renderers and editors.
 */
export {
  TimeSeriesOptionsSchema,
  StatOptionsSchema,
  GaugeOptionsSchema,
  BarGaugeOptionsSchema,
  TableOptionsSchema,
  LogsOptionsSchema,
  StatusOptionsSchema,
  TextOptionsSchema,
  SectionOptionsSchema,
  DividerOptionsSchema,
  parseOptions,
  type TimeSeriesOptions,
  type StatOptions,
  type GaugeOptions,
  type BarGaugeOptions,
  type TableOptions,
  type LogsOptions,
  type StatusOptions,
  type TextOptions,
  type SectionOptions,
  type DividerOptions,
} from "@checkstack/dashboards-common";
