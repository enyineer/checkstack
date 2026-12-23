import { describe, expect, it } from "bun:test";
import { defineMessages } from "./text";
import {
  StoredTextSchema,
  fillTextParams,
  isStoredText,
  resolveAnyText,
  resolveStoredText,
  toStoredText,
} from "./stored-text";

const messages = defineMessages({
  plugin: { pluginId: "demo" },
  messages: { stopped: "{count} of {total} metrics stopped reporting", plain: "Plain" },
});

describe("StoredText", () => {
  it("freezes a message ref with its params", () => {
    expect(toStoredText({ ref: messages.stopped, params: { count: 4, total: 5 } })).toEqual({
      key: "demo.stopped",
      default: "{count} of {total} metrics stopped reporting",
      params: { count: 4, total: 5 },
    });
  });

  it("omits params when there are none", () => {
    expect(toStoredText({ ref: messages.plain })).toEqual({ key: "demo.plain", default: "Plain" });
    expect(toStoredText({ ref: messages.plain, params: {} })).toEqual({
      key: "demo.plain",
      default: "Plain",
    });
  });

  it("resolves by filling params into the default", () => {
    const stored = toStoredText({ ref: messages.stopped, params: { count: 4, total: 5 } });
    expect(resolveStoredText(stored)).toBe("4 of 5 metrics stopped reporting");
  });

  it("leaves an unknown placeholder as written and ignores extra params", () => {
    expect(fillTextParams({ template: "{a} and {b}", params: { a: 1, c: 3 } })).toBe("1 and {b}");
    expect(fillTextParams({ template: "no params" })).toBe("no params");
  });

  it("survives a JSON round trip and validates through the schema", () => {
    const stored = toStoredText({ ref: messages.stopped, params: { count: 1, total: 2 } });
    const parsed = StoredTextSchema.parse(JSON.parse(JSON.stringify(stored)));
    expect(resolveStoredText(parsed)).toBe("1 of 2 metrics stopped reporting");
  });

  it("rejects a malformed value", () => {
    expect(isStoredText({ key: "", default: "x" })).toBe(false);
    expect(isStoredText({ key: "a.b" })).toBe(false);
    expect(isStoredText({ key: "a.b", default: "x", params: { n: { deep: 1 } } })).toBe(false);
    expect(isStoredText("text")).toBe(false);
  });

  it("resolveAnyText handles strings, refs and stored text", () => {
    expect(resolveAnyText("Hello")).toBe("Hello");
    expect(resolveAnyText(messages.plain)).toBe("Plain");
    expect(
      resolveAnyText(toStoredText({ ref: messages.stopped, params: { count: 2, total: 3 } })),
    ).toBe("2 of 3 metrics stopped reporting");
  });
});
