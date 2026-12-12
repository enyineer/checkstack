import { describe, expect, test } from "bun:test";
import {
  BLOCK_ERROR_KEY,
  hasConfigFields,
  layoutIssuesByBlock,
  schemaWithoutKeys,
  previewSource,
  withWidgetDefaults,
} from "./widget-config.logic";

const schema = {
  type: "object",
  properties: {
    systemIds: { type: "array" },
    groupIds: { type: "array" },
    limit: { type: "integer" },
  },
  required: ["systemIds", "limit"],
  "x-statuspage-editor-parts": ["statuspage.event-feed-scope"],
};

describe("schemaWithoutKeys", () => {
  test("drops the keys an editor part owns, from properties and required", () => {
    const rest = schemaWithoutKeys({ schema, keys: ["systemIds", "groupIds"] });
    expect(Object.keys(rest.properties as object)).toEqual(["limit"]);
    expect(rest.required).toEqual(["limit"]);
    expect(rest["x-statuspage-editor-parts"]).toEqual(["statuspage.event-feed-scope"]);
  });

  test("no parts keeps the schema", () => {
    expect(schemaWithoutKeys({ schema, keys: [] })).toEqual(schema);
  });
});

describe("hasConfigFields", () => {
  test("a divider has none", () => {
    expect(hasConfigFields({ type: "object", properties: {} })).toBe(false);
    expect(hasConfigFields(schema)).toBe(true);
  });
});

describe("layoutIssuesByBlock", () => {
  test("maps config issues to their block and path, type issues to the block", () => {
    const { byBlock, unmapped } = layoutIssuesByBlock({
      blockIds: ["b0", "b1"],
      issues: [
        { path: ["draftLayout", 1, "config", "systemId"], message: "System is required" },
        { path: ["draftLayout", 1, "config", "items", 0, "systemId"], message: "Too short" },
        { path: ["draftLayout", 0, "type"], message: "Unknown widget type" },
        { path: ["title"], message: "Title is too long" },
        { path: ["draftLayout", 7, "config", "x"], message: "Gone" },
      ],
    });
    expect(byBlock).toEqual({
      b1: { systemId: "System is required", "items.0.systemId": "Too short" },
      b0: { [BLOCK_ERROR_KEY]: "Unknown widget type" },
    });
    expect(unmapped).toEqual(["Title is too long", "Gone"]);
  });
});

describe("withWidgetDefaults (UX critic M8: no false unsaved changes)", () => {
  const incidents = {
    type: "object",
    properties: {
      limit: { type: "number", default: 5 },
      showUpdates: { type: "boolean", default: true },
    },
  } as const;
  const schemaOf = (type: string) => (type === "incidents" ? incidents : undefined);

  test("fills the defaults the config form would add on mount", () => {
    const config: Record<string, unknown> = { limit: 3 };
    const [block] = withWidgetDefaults({
      blocks: [{ id: "b", type: "incidents", config }],
      schemaOf,
    });
    expect(block?.config).toEqual({ limit: 3, showUpdates: true });
  });

  test("keeps a complete block and an unknown widget as they are", () => {
    const complete = { id: "c", type: "incidents", config: { limit: 3, showUpdates: false } };
    const unknown = { id: "u", type: "other", config: { a: 1 } };
    const [a, b] = withWidgetDefaults({ blocks: [complete, unknown], schemaOf });
    expect(a).toBe(complete);
    expect(b).toBe(unknown);
  });
});

describe("previewSource (UX critic M8: real data in the preview)", () => {
  const saved = { id: "b", type: "t", config: { limit: 5 } };
  test("config-rendered widgets always preview from config", () => {
    expect(
      previewSource({ block: saved, saved, resolved: false, previewFromConfig: true }),
    ).toBe("config");
  });
  test("an unchanged block shows the resolved draft data", () => {
    expect(
      previewSource({ block: { ...saved }, saved, resolved: true, previewFromConfig: false }),
    ).toBe("resolved");
    expect(
      previewSource({ block: saved, saved, resolved: false, previewFromConfig: false }),
    ).toBe("loading");
  });
  test("an edited or new block asks for a save", () => {
    expect(
      previewSource({
        block: { ...saved, config: { limit: 3 } },
        saved,
        resolved: true,
        previewFromConfig: false,
      }),
    ).toBe("unsaved");
    expect(
      previewSource({ block: saved, saved: undefined, resolved: false, previewFromConfig: false }),
    ).toBe("unsaved");
  });
});
