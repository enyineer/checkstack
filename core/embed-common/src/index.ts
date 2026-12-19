// The embed platform's frozen contract (P1-freeze): the versioned widget layout
// vocabulary, the widget declaration / DTO, the read procedures and their
// access rules. Hosts (Backstage, dashboards, external embeds) build against
// these names.

export { pluginMetadata } from "./plugin-metadata";
export {
  embedResource,
  embedAccess,
  embedResourceTypes,
} from "./access";
export { embedCapabilities } from "./capabilities";

export {
  WIDGET_DATA_LIMITS,
  WIDGET_LAYOUT_LIMITS,
  WIDGET_LAYOUT_VERSION,
  measureWidgetLayout,
  type MeasurableLayoutNode,
  type WidgetLayoutSize,
} from "./limits";
export {
  WIDGET_ACCENTS,
  WIDGET_ALIGNMENTS,
  WIDGET_DENSITIES,
  WIDGET_EMPHASIS,
  WIDGET_SIZES,
  WIDGET_TONES,
  widgetAccentSchema,
  widgetAlignmentSchema,
  widgetDensitySchema,
  widgetEmphasisSchema,
  widgetSizeSchema,
  widgetToneSchema,
  type WidgetAccent,
  type WidgetAlignment,
  type WidgetDensity,
  type WidgetEmphasis,
  type WidgetSize,
  type WidgetTone,
} from "./tokens";
export {
  WIDGET_LINK_SCHEMES,
  isAllowedWidgetLink,
  isAllowedWidgetOpenUrl,
  parseWidgetUrl,
  widgetLinkUrlSchema,
  widgetOpenUrlSchema,
  type WidgetLinkScheme,
} from "./links";
export {
  WIDGET_FORMATS,
  WIDGET_THRESHOLD_OPS,
  dataBindingSchema,
  thresholdToneSchema,
  widgetFormatSchema,
  widgetThresholdOpSchema,
  widgetThresholdSchema,
  type DataBinding,
  type ThresholdTone,
  type WidgetFormat,
  type WidgetThreshold,
  type WidgetThresholdOp,
} from "./data-binding";
export {
  layoutNodeSchema,
  widgetElementSchemas,
  widgetLayoutPrimitiveSchemas,
  widgetLayoutSchema,
  widgetStateTemplateSchema,
  type WidgetElementType,
  type WidgetLayout,
  type WidgetLayoutNode,
  type WidgetLayoutPrimitiveType,
  type WidgetStateTemplate,
} from "./layout";
export type {
  BarElement,
  BadgeElement,
  BigNumberElement,
  ColumnsNode,
  DividerNode,
  GridNode,
  HeatStripElement,
  IconElement,
  KeyValueElement,
  LinkElement,
  ListElement,
  ProgressElement,
  RowNode,
  SectionNode,
  SparklineElement,
  StackNode,
  StatElement,
  StatusDotElement,
  TableElement,
  TextElement,
  TimeSeriesElement,
  WidgetElementProps,
  WidgetLayoutContainer,
  WidgetLayoutElement,
  WidgetLayoutProps,
} from "./layout";
export {
  WIDGET_SCOPES,
  WIDGET_SURFACES,
  widgetAppliesToSchema,
  widgetDataSourceSchema,
  widgetDeclarationSchema,
  widgetDescriptorSchema,
  widgetEnvironmentSchema,
  widgetScopeSchema,
  widgetSurfaceSchema,
  type WidgetAppliesTo,
  type WidgetDataSource,
  type WidgetDeclaration,
  type WidgetDescriptor,
  type WidgetEnvironment,
  type WidgetScope,
  type WidgetSurface,
} from "./widget-declaration";
export {
  widgetDataEnvelopeSchema,
  type WidgetDataEnvelope,
} from "./widget-dto";
export {
  INSTANCE_SYSTEM_CAP,
  decideInstanceWidgetAccess,
  decideWidgetDataAccess,
  type InstanceWidgetAccessDecision,
  type InstanceWidgetAccessInput,
  type WidgetDataAccessDecision,
  type WidgetDataAccessInput,
  type WidgetDataDeniedReason,
} from "./widget-access";
export {
  EMBED_SCHEMA_BASE_PATH,
  WIDGET_LAYOUT_SCHEMA_PATH,
} from "./schema-endpoint";
export {
  ENTITY_LINK_PROVENANCE,
  widgetFilterSchema,
  type WidgetFilter,
  EmbedApi,
  embedContract,
  entityLinkProvenanceSchema,
  entityLinkSchema,
  type EntityLink,
  type EntityLinkProvenance,
} from "./rpc-contract";
export {
  EMBED_WIDGET_SURFACE_DEFAULTS,
  embedSurfaceToggleSchema,
  embedWidgetSurfaceSettings,
  embedWidgetSurfaceSettingsSchema,
  type EmbedSurfaceToggle,
  type EmbedWidgetSurfaceSettings,
} from "./widget-surface-settings";
export { embedSettingsPage } from "./settings";
export { embedRoutes } from "./routes";
export { renderWidgetLayoutJsonSchema } from "./generated-schema";
