import { afterEach, describe, expect, it } from "bun:test";
import {
  defineSettingsPage,
  defineSettingsSection,
  definePluginMetadata, testPluginMetadata } from "@checkstack/common";
import { hostPluginRegistry } from "./plugin-registry";
import { isSettingsSectionShown, type SettingsPageView } from "./settings";

const page = defineSettingsPage({
  pluginId: "alpha",
  id: "alpha-page",
  group: "organization",
  label: "Alpha",
  description: "Alpha settings.",
  icon: "Settings",
  sections: [{ id: "one", label: "One", gate: { signedIn: true } }],
});

const load = async () => ({ default: () => null });

const contribution = defineSettingsSection({
  pageId: "alpha-page",
  pluginId: "beta",
  section: { id: "two", label: "Two", gate: { signedIn: true } },
});

afterEach(() => hostPluginRegistry.reset());

describe("plugin registry settings", () => {
  it("collects pages and contributed sections across plugins", () => {
    hostPluginRegistry.register({
      metadata: definePluginMetadata(testPluginMetadata({ pluginId: "alpha" })),
      settings: { pages: [{ descriptor: page, load, sectionLayout: "tabs" }] },
    });
    hostPluginRegistry.register({
      metadata: definePluginMetadata(testPluginMetadata({ pluginId: "beta" })),
      settings: { sections: [{ contribution }] },
    });
    const settings = hostPluginRegistry.getSettings();
    expect(settings.pages.map((p) => p.descriptor.id)).toEqual(["alpha-page"]);
    expect(settings.sections.map((s) => s.contribution.section.id)).toEqual([
      "two",
    ]);
    // Memoized per version: same reference until the registry changes.
    expect(hostPluginRegistry.getSettings()).toBe(settings);
  });

  it("picks up a settings page registered at runtime (a Plugin Manager install)", () => {
    // The settings shell reads pages through `useRegisteredSettings`, a
    // `useSyncExternalStore` over this subscribe/getSettings pair: a plugin
    // registered after the app booted must notify and appear.
    const before = hostPluginRegistry.getSettings();
    let notified = 0;
    const unsubscribe = hostPluginRegistry.subscribe(() => {
      notified += 1;
    });
    hostPluginRegistry.register({
      metadata: definePluginMetadata(testPluginMetadata({ pluginId: "alpha" })),
      settings: { pages: [{ descriptor: page, load, sectionLayout: "tabs" }] },
    });
    unsubscribe();
    expect(notified).toBeGreaterThan(0);
    const after = hostPluginRegistry.getSettings();
    expect(after).not.toBe(before);
    expect(after.pages.map((p) => p.descriptor.id)).toEqual(["alpha-page"]);
  });

  it("rejects a page owned by another plugin", () => {
    expect(() =>
      hostPluginRegistry.register({
        metadata: definePluginMetadata(testPluginMetadata({ pluginId: "gamma" })),
        settings: { pages: [{ descriptor: page, load }] },
      }),
    ).toThrow(/may not register the settings page/);
  });

  it("rejects a duplicate page id", () => {
    hostPluginRegistry.register({
      metadata: definePluginMetadata(testPluginMetadata({ pluginId: "alpha" })),
      settings: { pages: [{ descriptor: page, load }] },
    });
    hostPluginRegistry.unregister("alpha");
    hostPluginRegistry.register({
      metadata: definePluginMetadata(testPluginMetadata({ pluginId: "alpha" })),
      settings: { pages: [{ descriptor: page, load }] },
    });
    expect(() =>
      hostPluginRegistry.register({
        metadata: definePluginMetadata(testPluginMetadata({ pluginId: "alpha-two" })),
        settings: {
          pages: [{ descriptor: { ...page, pluginId: "alpha-two" }, load }],
        },
      }),
    ).toThrow(/registered by both plugin "alpha" and plugin "alpha-two"/);
  });

  it("rejects a contribution declared for another plugin", () => {
    expect(() =>
      hostPluginRegistry.register({
        metadata: definePluginMetadata(testPluginMetadata({ pluginId: "delta" })),
        settings: { sections: [{ contribution }] },
      }),
    ).toThrow(/may not register the settings section/);
  });
});

describe("isSettingsSectionShown", () => {
  const view = (layout: SettingsPageView["layout"]): SettingsPageView => ({
    pageId: "alpha-page",
    title: "Alpha",
    description: "",
    layout,
    sections: [
      { id: "one", label: "One", href: "/settings/alpha-page/one" },
      { id: "two", label: "Two", href: "/settings/alpha-page/two" },
    ],
    activeSectionId: "two",
  });

  it("shows every section outside the shell", () => {
    expect(isSettingsSectionShown({ view: undefined, sectionId: "x" })).toBe(
      true,
    );
  });

  it("shows only the active section on a tabs page", () => {
    expect(
      isSettingsSectionShown({ view: view("tabs"), sectionId: "one" }),
    ).toBe(false);
    expect(
      isSettingsSectionShown({ view: view("tabs"), sectionId: "two" }),
    ).toBe(true);
  });

  it("shows every visible section on a stack page, never a hidden one", () => {
    expect(
      isSettingsSectionShown({ view: view("stack"), sectionId: "one" }),
    ).toBe(true);
    expect(
      isSettingsSectionShown({ view: view("stack"), sectionId: "hidden" }),
    ).toBe(false);
  });
});
