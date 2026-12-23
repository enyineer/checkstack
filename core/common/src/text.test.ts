import { describe, expect, it } from "bun:test";
import { defineAccessRule, defineResource } from "./access-utils";
import { defineCapabilities } from "./capabilities";
import {
  buildSettingsSearchIndex,
  defineSettingsPage,
} from "./settings";
import { PUBLIC_GATE } from "./gate";
import {
  defineMessages,
  isMessageRef,
  resolveOptionalText,
  resolveText,
} from "./text";

const metadata = { pluginId: "demo" };

describe("defineMessages", () => {
  it("qualifies every key with the plugin id and keeps the English default", () => {
    const messages = defineMessages(metadata, {
      incidents: "Incidents",
      createIncident: "Create incident",
    });
    expect(messages.incidents.key).toBe("demo.incidents");
    expect(messages.incidents.default).toBe("Incidents");
    expect(messages.createIncident.key).toBe("demo.createIncident");
  });

  it("scopes the same local key per plugin", () => {
    const a = defineMessages({ pluginId: "a" }, { title: "A" });
    const b = defineMessages({ pluginId: "b" }, { title: "B" });
    expect(a.title.key).not.toBe(b.title.key);
  });

  it("rejects a key containing a dot", () => {
    expect(() => defineMessages(metadata, { "a.b": "x" })).toThrow(/dot/);
  });

  it("renders the English default when interpolated, and serializes to { key, default }", () => {
    const { incidents } = defineMessages(metadata, { incidents: "Incidents" });
    expect(`Open ${String(incidents)}`).toBe("Open Incidents");
    expect(JSON.parse(JSON.stringify(incidents))).toEqual({
      key: "demo.incidents",
      default: "Incidents",
    });
    expect(Object.keys(incidents)).toEqual(["key", "default"]);
  });
});

describe("resolveText", () => {
  it("returns a plain string unchanged", () => {
    expect(resolveText("Health checks")).toBe("Health checks");
  });

  it("returns the default of a message ref", () => {
    const { title } = defineMessages(metadata, { title: "Status pages" });
    expect(resolveText(title)).toBe("Status pages");
    expect(isMessageRef(title)).toBe(true);
    expect(isMessageRef("x")).toBe(false);
  });

  it("passes undefined through resolveOptionalText", () => {
    expect(resolveOptionalText(undefined)).toBeUndefined();
    expect(resolveOptionalText("x")).toBe("x");
  });
});

describe("definitions that take Text", () => {
  const messages = defineMessages(metadata, {
    widget: "Widget",
    widgetPlural: "Widgets",
    read: "See widgets",
    title: "View widgets",
    page: "Widget settings",
    pageDescription: "Tune widgets",
    section: "General",
  });

  it("resolves message refs on access rules and resources", () => {
    const resource = defineResource(metadata, "widget", {
      label: messages.widget,
      labelPlural: messages.widgetPlural,
      levels: {
        read: { description: messages.read },
        manage: { description: "Edit widgets" },
      },
    });
    expect(resource.label).toBe("Widget");
    expect(resource.labelPlural).toBe("Widgets");
    expect(resource.rules.read.description).toBe("See widgets");
    expect(resource.rules.read.resourceLabel).toBe("Widget");
    const rule = defineAccessRule(metadata, { label: "Thing", labelPlural: "Things",
      resource: "thing",
      level: "read",
      description: messages.read,
    });
    expect(rule.description).toBe("See widgets");
    expect(rule.id).toBe("thing.read");
  });

  it("resolves a capability title and description", () => {
    const rule = defineAccessRule(metadata, { label: "Thing", labelPlural: "Things",
      resource: "thing",
      level: "read",
      description: "r",
    });
    const defined = defineCapabilities(
      { pluginId: "demo", title: "Demo" },
      {
        view: {
          title: messages.title,
          description: messages.read,
          level: "view",
          rules: [rule],
        },
      },
    );
    expect(defined.view.title).toBe("View widgets");
    expect(defined.view.description).toBe("See widgets");
  });

  it("indexes a settings page by the default of its message refs", () => {
    const page = defineSettingsPage({
      pluginId: "demo",
      id: "widgets",
      group: "platform",
      label: messages.page,
      description: messages.pageDescription,
      icon: "Settings",
      sections: [{ id: "general", label: messages.section, gate: PUBLIC_GATE }],
    });
    const entries = buildSettingsSearchIndex({ pages: [page] });
    expect(entries.map((entry) => entry.label)).toEqual([
      "Widget settings",
      "General",
    ]);
    expect(entries[1]?.breadcrumb).toBe(
      "Settings > Platform > Widget settings > General",
    );
  });
});
