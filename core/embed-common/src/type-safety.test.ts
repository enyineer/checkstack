import { describe, expect, it } from "bun:test";

import type { WidgetDeclaration, WidgetLayoutNode } from "./index";

/**
 * Type-level test (`.claude/rules/type-safety.md`): the widget vocabulary is
 * typed FROM its schemas, so a shape outside it does not compile.
 */
describe("widget type safety", () => {
  it("rejects an unknown surface at compile time", () => {
    const declaration: WidgetDeclaration = {
      id: "embed.example",
      surface: "entity-card",
      title: "Example",
      appliesTo: {},
      dataSource: { procedure: "healthcheck.getBulkSystemHealthStatus", inputMapping: {} },
      layout: { version: 1, root: { type: "text", markdown: "hello" } },
    };
    // @ts-expect-error - "sidebar" is not a WidgetSurface.
    const bad: WidgetDeclaration = { ...declaration, surface: "sidebar" };
    expect(bad).toBeDefined();
  });

  it("rejects an unknown layout node type at compile time", () => {
    // @ts-expect-error - "iframe" is not in the widget vocabulary.
    const bad: WidgetLayoutNode = { type: "iframe", src: "https://evil.example" };
    expect(bad).toBeDefined();
  });
});
