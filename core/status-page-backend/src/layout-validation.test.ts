import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, test } from "bun:test";
import { z } from "zod";
import type { PluginMetadata } from "@checkstack/common";
import { Versioned } from "@checkstack/backend-api";
import {
  eventFeedWidgetConfigSchema,
  statusWidgetConfigRegistry,
  StatusPageLayoutInputSchema,
} from "@checkstack/status-page-common";
import {
  createWidgetConfigValidator,
  describeLayoutIssues,
  validateLayoutConfigs,
} from "./layout-validation";
import { defineWidgetType } from "@checkstack/status-page-backend-api";
import { createWidgetTypeRegistry } from "./widget-registry";

const UptimeConfig = z.object({
  systemId: z.string().min(1, "Pick a system"),
  days: z.number().int().min(1).max(90).default(90),
});

function registry() {
  const r = createWidgetTypeRegistry();
  const meta: PluginMetadata = testPluginMetadata({ pluginId: "statuspage" });
  r.register({
    definition: defineWidgetType({
      id: "uptime",
      label: "Uptime",
      description: "Uptime bars",
      category: "Status",
      binding: "systems",
      config: new Versioned({ version: 1, schema: UptimeConfig }),
      dtoSchema: z.object({}),
      boundResources: () => [],
      resolvePublic: async () => ({}),
    }),
    pluginMetadata: meta,
  });
  r.register({
    definition: defineWidgetType({
      id: "incidents",
      label: "Incidents",
      description: "Incidents",
      category: "Events",
      binding: "systems",
      config: new Versioned({ version: 1, schema: eventFeedWidgetConfigSchema() }),
      dtoSchema: z.object({}),
      boundResources: () => [],
      resolvePublic: async () => ({}),
    }),
    pluginMetadata: meta,
  });
  return r;
}

describe("validateLayoutConfigs", () => {
  test("a valid layout (configs omitted or complete) has no issues", () => {
    expect(
      validateLayoutConfigs({
        registry: registry(),
        layout: [
          { type: "statuspage.uptime", config: { systemId: "s1", days: 30 } },
          { type: "statuspage.incidents" },
          { type: "statuspage.incidents", config: { systemIds: ["s1"], limit: 3 } },
        ],
      }),
    ).toEqual([]);
  });

  test("reports every issue at once, each at its path", () => {
    const issues = validateLayoutConfigs({
      registry: registry(),
      layout: [
        { type: "statuspage.uptime", config: { days: 1.5, color: "red" } },
        { type: "ghost.widget", config: {} },
        { type: "statuspage.incidents", config: "nope" },
        { type: "statuspage.incidents", config: { pastMaxAgeDays: 365 } },
      ],
    });
    const paths = issues.map((issue) => issue.path.join("."));
    expect(paths).toContain("0.config.color");
    expect(paths).toContain("0.config.systemId");
    expect(paths).toContain("0.config.days");
    expect(paths).toContain("1.type");
    expect(paths).toContain("2.config");
    expect(paths).toContain("3.config.pastMaxAgeDays");
    const unknown = issues.find((issue) => issue.path.join(".") === "1.type");
    expect(unknown?.message).toContain("statuspage.uptime");
    expect(describeLayoutIssues(issues)).toContain("and");
  });
});

describe("createWidgetConfigValidator", () => {
  test("serves each registered widget's config schema to the AI dry run", () => {
    const validator = createWidgetConfigValidator({ registry: registry() });
    expect(validator.registry.id).toBe(statusWidgetConfigRegistry.id);
    expect(validator.typeIds()).toEqual(["statuspage.uptime", "statuspage.incidents"]);
    expect(validator.schemaOf({ typeId: "statuspage.uptime" })).toBe(UptimeConfig);
    expect(validator.schemaOf({ typeId: "ghost.widget" })).toBeUndefined();
  });

  test("a layout block's config carries the registry marker", () => {
    const block = StatusPageLayoutInputSchema.element;
    expect(block.shape.config).toBeDefined();
  });
});
