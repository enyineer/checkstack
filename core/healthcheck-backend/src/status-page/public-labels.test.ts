import { describe, expect, it } from "bun:test";
import type {
  StatusWidgetTypeExtensionPoint,
  WidgetTypeDefinition,
} from "@checkstack/status-page-backend-api";
import {
  registerHealthcheckStatusWidgets,
  systemHealthPublicLabels,
} from "./widgets";

function systemHealthWidget(): WidgetTypeDefinition | undefined {
  const byId = new Map<string, WidgetTypeDefinition>();
  const ext: StatusWidgetTypeExtensionPoint = {
    register: (def) => {
      byId.set(def.id, def);
    },
  };
  registerHealthcheckStatusWidgets(ext);
  return [...byId.values()].find((w) => w.id.endsWith("systemHealth"));
}

describe("systemHealthPublicLabels", () => {
  it("returns only the labels the page author set, keyed by system id", () => {
    expect(
      systemHealthPublicLabels({
        config: { items: [{ systemId: "a", label: "Storefront" }, { systemId: "b" }] },
      } as never),
    ).toEqual({ a: "Storefront" });
  });

  it("is registered on the systemHealth widget so a public page names the system by its label, not its id", () => {
    const widget = systemHealthWidget();
    expect(widget?.publicSystemLabels).toBeDefined();
    const labels = widget?.publicSystemLabels?.({
      config: {
        items: [{ systemId: "8f2c-uuid", label: "Storefront" }],
      },
    });
    expect(labels).toEqual({ "8f2c-uuid": "Storefront" });
    expect(Object.values(labels ?? {})).not.toContain("8f2c-uuid");
  });
});
