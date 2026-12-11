import { describe, expect, test } from "bun:test";
import {
  BLOCK_ERROR_KEY,
  hasConfigFields,
  layoutIssuesByBlock,
  schemaWithoutKeys,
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
