import { describe, expect, it } from "bun:test";
import { BUILTIN_WIDGET_IDS } from "@checkstack/status-page-common";
import { mergeWidgetRenderers, type WidgetRenderer } from "./renderer-map";
import { BUILTIN_WIDGET_RENDERERS } from "./renderers";

const Builtin: WidgetRenderer = () => null;
const Plugin: WidgetRenderer = () => null;
const Impostor: WidgetRenderer = () => null;

describe("mergeWidgetRenderers", () => {
  it("includes every built-in renderer", () => {
    const map = mergeWidgetRenderers({ "statuspage.text": Builtin }, []);
    expect(map.get("statuspage.text")).toBe(Builtin);
  });

  it("adds plugin-contributed renderers under their widget-type id", () => {
    const map = mergeWidgetRenderers({ "statuspage.text": Builtin }, [
      { widgetTypeId: "myplugin.latency", component: Plugin },
    ]);
    expect(map.get("myplugin.latency")).toBe(Plugin);
    expect(map.get("statuspage.text")).toBe(Builtin);
  });

  it("does NOT let a contribution shadow a built-in content renderer", () => {
    const map = mergeWidgetRenderers({ "statuspage.text": Builtin }, [
      { widgetTypeId: "statuspage.text", component: Impostor },
    ]);
    expect(map.get("statuspage.text")).toBe(Builtin);
  });
});

describe("the built-in renderers", () => {
  it("are exactly the content widgets (every domain widget is the owner's)", () => {
    expect(Object.keys(BUILTIN_WIDGET_RENDERERS).toSorted()).toEqual(
      [
        BUILTIN_WIDGET_IDS.text,
        BUILTIN_WIDGET_IDS.heading,
        BUILTIN_WIDGET_IDS.links,
        BUILTIN_WIDGET_IDS.image,
        BUILTIN_WIDGET_IDS.divider,
      ].toSorted(),
    );
  });
});
