import { describe, expect, it } from "bun:test";
import type { StatusPageLayout } from "@checkstack/status-page-common";
import { pagePublicSystemLabels } from "./public-system-labels";
import type { RegisteredWidgetType } from "./widget-registry";

type Labels = (args: { config: unknown }) => Record<string, string>;

/** A registry whose widgets expose `publicSystemLabels` hooks (or none). */
function registryOf(hooks: Record<string, Labels | undefined>) {
  return {
    get: (id: string) =>
      id in hooks
        ? ({ publicSystemLabels: hooks[id] } as unknown as RegisteredWidgetType)
        : undefined,
  };
}

const block = ({ type, config = {} }: { type: string; config?: unknown }) => ({
  id: type,
  type,
  config,
});

const layoutOf = (...blocks: ReturnType<typeof block>[]) =>
  blocks as unknown as StatusPageLayout;

describe("pagePublicSystemLabels", () => {
  it("merges the labels of every block that declares them", () => {
    const labels = pagePublicSystemLabels({
      layout: layoutOf(block({ type: "a" }), block({ type: "b" })),
      registry: registryOf({
        a: () => ({ s1: "Checkout" }),
        b: () => ({ s2: "Payments" }),
      }),
    });
    expect(labels).toEqual({ s1: "Checkout", s2: "Payments" });
  });

  it("lets the first block in layout order win for a system", () => {
    const labels = pagePublicSystemLabels({
      layout: layoutOf(block({ type: "a" }), block({ type: "b" })),
      registry: registryOf({
        a: () => ({ s1: "Checkout" }),
        b: () => ({ s1: "Storefront" }),
      }),
    });
    expect(labels).toEqual({ s1: "Checkout" });
  });

  it("trims labels and drops blank ones", () => {
    const labels = pagePublicSystemLabels({
      layout: layoutOf(block({ type: "a" })),
      registry: registryOf({ a: () => ({ s1: "  Checkout ", s2: "   " }) }),
    });
    expect(labels).toEqual({ s1: "Checkout" });
  });

  it("skips widgets without the hook and unknown widget types", () => {
    const labels = pagePublicSystemLabels({
      layout: layoutOf(
        block({ type: "plain" }),
        block({ type: "missing" }),
        block({ type: "a" }),
      ),
      registry: registryOf({ plain: undefined, a: () => ({ s1: "Checkout" }) }),
    });
    expect(labels).toEqual({ s1: "Checkout" });
  });

  it("treats a block whose config the widget cannot read as naming no systems", () => {
    const labels = pagePublicSystemLabels({
      layout: layoutOf(block({ type: "bad" }), block({ type: "a" })),
      registry: registryOf({
        bad: () => {
          throw new Error("malformed config");
        },
        a: () => ({ s1: "Checkout" }),
      }),
    });
    expect(labels).toEqual({ s1: "Checkout" });
  });

  it("passes each block its own config", () => {
    const seen: unknown[] = [];
    pagePublicSystemLabels({
      layout: layoutOf(block({ type: "a", config: { n: 1 } })),
      registry: registryOf({
        a: ({ config }) => {
          seen.push(config);
          return {};
        },
      }),
    });
    expect(seen).toEqual([{ n: 1 }]);
  });
});
