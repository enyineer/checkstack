import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { field, foreignResourceType, toInputJsonSchema } from "@checkstack/common";
import {
  deriveWidgetExampleConfig,
  findResourceIdPlaceholders,
  isResourceIdPlaceholder,
  resourceIdPlaceholder,
  widgetResourceFields,
} from "./widget-examples";
import { eventFeedWidgetConfigSchema, ImageConfigSchema } from "./widget-types";

const SYSTEM = foreignResourceType({ qualified: "catalog.system" });
const GROUP = foreignResourceType({ qualified: "catalog.group" });

/** The shape of a domain widget that lists systems (one row per system). */
const RowsConfigSchema = z.object({
  items: field
    .ui(
      z.array(
        z.object({
          systemId: field.resource({ type: SYSTEM, action: "manage", label: "System" }),
          label: field.ui(z.string().max(120), { label: "Public label" }).optional(),
        }),
      ),
      { label: "Systems" },
    )
    .default([]),
  showUptime: field.boolean({ label: "Show uptime" }).default(false),
});

const GroupConfigSchema = z.object({
  groupId: field.resource({ type: GROUP, action: "read", label: "Group" }),
  collapse: field.boolean({ label: "Collapse" }).default(false),
});

describe("widgetResourceFields", () => {
  test("lists every resource-id field with its type, nested rows included", () => {
    expect(widgetResourceFields(toInputJsonSchema(RowsConfigSchema))).toEqual([
      { path: "items[].systemId", resourceType: "catalog.system", multiple: false },
    ]);
    expect(
      widgetResourceFields(toInputJsonSchema(eventFeedWidgetConfigSchema())),
    ).toEqual([
      { path: "systemIds", resourceType: "catalog.system", multiple: true },
      { path: "groupIds", resourceType: "catalog.group", multiple: true },
      { path: "excludedSystemIds", resourceType: "catalog.system", multiple: true },
    ]);
  });

  test("a content widget has none", () => {
    expect(widgetResourceFields(toInputJsonSchema(ImageConfigSchema))).toEqual([]);
  });
});

describe("deriveWidgetExampleConfig", () => {
  test("the owner's example wins", () => {
    expect(
      deriveWidgetExampleConfig({
        configSchema: toInputJsonSchema(ImageConfigSchema),
        example: { url: "https://example.com/logo.png" },
      }),
    ).toEqual({ url: "https://example.com/logo.png" });
  });

  test("a required resource id gets a placeholder and the rest keeps its defaults", () => {
    expect(
      deriveWidgetExampleConfig({ configSchema: toInputJsonSchema(GroupConfigSchema) }),
    ).toEqual({ groupId: resourceIdPlaceholder("catalog.group"), collapse: false });
  });

  test("a list of bound rows shows one example row", () => {
    expect(
      deriveWidgetExampleConfig({ configSchema: toInputJsonSchema(RowsConfigSchema) }),
    ).toEqual({
      items: [{ systemId: "<catalog.system id>" }],
      showUptime: false,
    });
  });

  test("every required field without a default gets a value", () => {
    const example = deriveWidgetExampleConfig({
      configSchema: toInputJsonSchema(ImageConfigSchema),
    });
    expect(ImageConfigSchema.safeParse(example).success).toBe(true);
  });

  test("the derived example of an event feed is valid as is", () => {
    const schema = eventFeedWidgetConfigSchema();
    const example = deriveWidgetExampleConfig({ configSchema: toInputJsonSchema(schema) });
    expect(schema.safeParse(example).success).toBe(true);
  });
});

describe("placeholders", () => {
  test("are recognised and located wherever they are left", () => {
    expect(isResourceIdPlaceholder("<catalog.system id>")).toBe(true);
    expect(isResourceIdPlaceholder("3f2a-system")).toBe(false);
    expect(
      findResourceIdPlaceholders({
        items: [{ systemId: "s-1" }, { systemId: "<catalog.system id>" }],
        groupIds: ["<catalog.group id>"],
      }),
    ).toEqual([
      ["items", 1, "systemId"],
      ["groupIds", 0],
    ]);
  });
});
