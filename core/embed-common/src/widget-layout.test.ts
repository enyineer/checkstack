import { describe, expect, it } from "bun:test";

import { WIDGET_DATA_LIMITS, widgetLayoutSchema, type StackNode } from "./index";
import { WIDGET_LAYOUT_LIMITS, measureWidgetLayout } from "./limits";

const validLayout = {
  version: 1,
  root: {
    type: "stack",
    children: [
      {
        type: "stat",
        label: "Health",
        value: { path: "health.status" },
        thresholds: [{ op: "eq", value: 0, tone: "success" }],
      },
      { type: "link", text: "Open in Checkstack", href: "https://checkstack.example.com/systems/1" },
    ],
  },
} as const;

/** A nested stack tree of the requested depth. */
function nestedStack({ depth }: { depth: number }): StackNode {
  let node: StackNode = { type: "stack", children: [] };
  for (let i = 1; i < depth; i++) {
    node = { type: "stack", children: [node] };
  }
  return node;
}

describe("widgetLayoutSchema", () => {
  it("accepts a valid layout", () => {
    const parsed = widgetLayoutSchema.safeParse(validLayout);
    expect(parsed.success).toBe(true);
  });

  it("rejects a wrong vocabulary version", () => {
    const parsed = widgetLayoutSchema.safeParse({ ...validLayout, version: 2 });
    expect(parsed.success).toBe(false);
  });

  it("rejects an unknown node type", () => {
    const parsed = widgetLayoutSchema.safeParse({
      version: 1,
      root: { type: "iframe", src: "https://evil.example.com" },
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects a link with a non-allow-listed scheme", () => {
    for (const href of ["javascript:alert(1)", "data:text/html,x", "vbscript:msgbox"]) {
      const parsed = widgetLayoutSchema.safeParse({
        version: 1,
        root: { type: "link", text: "Click", href },
      });
      expect(parsed.success).toBe(false);
    }
  });

  it("accepts http(s) and mailto links", () => {
    for (const href of ["https://a.example", "http://a.example", "mailto:ops@example.com"]) {
      const parsed = widgetLayoutSchema.safeParse({
        version: 1,
        root: { type: "link", text: "Click", href },
      });
      expect(parsed.success).toBe(true);
    }
  });

  it("rejects a text element over the markdown size bound", () => {
    const parsed = widgetLayoutSchema.safeParse({
      version: 1,
      root: {
        type: "text",
        markdown: "x".repeat(WIDGET_DATA_LIMITS.maxMarkdownLength + 1),
      },
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects a layout nested deeper than the bound", () => {
    const parsed = widgetLayoutSchema.safeParse({
      version: 1,
      root: nestedStack({ depth: WIDGET_LAYOUT_LIMITS.maxDepth + 1 }),
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects a layout with more nodes than the bound", () => {
    // One root, each child a stack of maxChildren leaves: 1 + 50 + 2500 nodes.
    const leaves = Array.from({ length: WIDGET_LAYOUT_LIMITS.maxChildren }, () => ({
      type: "text",
      markdown: "x",
    }));
    const children = Array.from({ length: WIDGET_LAYOUT_LIMITS.maxChildren }, () => ({
      type: "stack",
      children: leaves,
    }));
    const parsed = widgetLayoutSchema.safeParse({
      version: 1,
      root: { type: "stack", children },
    });
    expect(parsed.success).toBe(false);
  });

  it("accepts every element type", () => {
    const elements = [
      { type: "stat", label: "L", value: { path: "a" } },
      { type: "bigNumber", value: { path: "a" } },
      { type: "badge", text: "ok" },
      { type: "statusDot", tone: "warning" },
      { type: "icon", name: "check" },
      { type: "text", markdown: "hello" },
      { type: "keyValue", items: [{ key: "k", value: { path: "a" } }] },
      { type: "list", items: { path: "items" } },
      {
        type: "table",
        columns: [{ key: "name", label: "Name" }],
        rows: { path: "rows" },
      },
      { type: "progress", value: { path: "a" } },
      { type: "sparkline", data: { path: "series" } },
      { type: "timeSeries", data: { path: "series" } },
      { type: "bar", data: { path: "bars" } },
      { type: "heatStrip", data: { path: "cells" } },
      { type: "link", text: "Open", href: "https://a.example" },
    ];
    for (const element of elements) {
      const parsed = widgetLayoutSchema.safeParse({ version: 1, root: element });
      expect(parsed.success, `element ${element.type} should parse`).toBe(true);
    }
  });
});

describe("measureWidgetLayout", () => {
  it("counts nodes and depth", () => {
    const measured = measureWidgetLayout({ node: nestedStack({ depth: 3 }) });
    expect(measured.depth).toBe(3);
    expect(measured.nodes).toBe(3);
  });

  it("is defensive about malformed input", () => {
    expect(measureWidgetLayout({ node: {} })).toEqual({ nodes: 1, depth: 1 });
  });
});
