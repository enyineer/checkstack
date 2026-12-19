import { z } from "zod";
import { Versioned } from "@checkstack/backend-api";
import {
  pluginMetadata,
  TextConfigSchema,
  TextDtoSchema,
  HeadingConfigSchema,
  HeadingDtoSchema,
  LinksConfigSchema,
  LinksDtoSchema,
  ImageConfigSchema,
  ImageDtoSchema,
  DividerConfigSchema,
  DividerDtoSchema,
} from "@checkstack/status-page-common";
import {
  defineWidgetType,
  NO_WIDGET_BINDING,
  type WidgetTypeRegistration,
} from "@checkstack/status-page-backend-api";
import type { WidgetTypeRegistry } from "./widget-registry";

/**
 * The CONTENT widgets — the only built-ins the status-page platform owns,
 * because they bind no domain resources (their config IS their public DTO).
 * The domain widgets (system health, uptime, incidents, maintenance, ...) are
 * contributed by their OWNING plugins via `statusWidgetTypeExtensionPoint`, so
 * this package never depends on catalog/healthcheck/incident/maintenance.
 */
function staticWidget<TDto, TConfig extends TDto>({
  id,
  label,
  description,
  configSchema,
  dtoSchema,
  example,
}: {
  id: string;
  label: string;
  description: string;
  /** A complete example config, served to agents (and tested to be valid). */
  example: TConfig & Record<string, unknown>;
  configSchema: z.ZodType<TConfig>;
  /** A content widget's config IS its public DTO, so it must fit this schema. */
  dtoSchema: z.ZodType<TDto>;
}): WidgetTypeRegistration {
  return defineWidgetType({
    id,
    label,
    description,
    category: "Content",
    binding: NO_WIDGET_BINDING,
    previewFromConfig: true,
    example,
    config: new Versioned({ version: 1, schema: configSchema }),
    dtoSchema,
    boundResources: () => [],
    resolvePublic: async ({ config }) => config,
  });
}

/** Register the content widgets the platform owns directly. */
export function registerContentWidgets(registry: WidgetTypeRegistry): void {
  const widgets: WidgetTypeRegistration[] = [
    staticWidget({
      id: "text",
      label: "Text",
      description: "A Markdown text block (rendered sanitized).",
      example: {
        markdown:
          "We post updates here during incidents and planned maintenance. Subscribe to get them by email.",
      },
      configSchema: TextConfigSchema,
      dtoSchema: TextDtoSchema,
    }),
    staticWidget({
      id: "heading",
      label: "Heading",
      description: "A section heading.",
      example: { text: "Services", level: 2 },
      configSchema: HeadingConfigSchema,
      dtoSchema: HeadingDtoSchema,
    }),
    staticWidget({
      id: "links",
      label: "Links",
      description: "A list of labelled links.",
      example: {
        links: [
          { label: "Support", url: "https://example.com/support" },
          { label: "Status history", url: "https://example.com/history" },
        ],
      },
      configSchema: LinksConfigSchema,
      dtoSchema: LinksDtoSchema,
    }),
    staticWidget({
      id: "image",
      label: "Image / logo",
      description: "An image (e.g. your logo).",
      example: { url: "https://example.com/logo.png", alt: "Company logo", maxHeight: 48 },
      configSchema: ImageConfigSchema,
      dtoSchema: ImageDtoSchema,
    }),
    staticWidget({
      id: "divider",
      label: "Divider",
      description: "A horizontal divider.",
      example: {},
      configSchema: DividerConfigSchema,
      dtoSchema: DividerDtoSchema,
    }),
  ];
  for (const w of widgets) registry.register({ definition: w, pluginMetadata });
}
