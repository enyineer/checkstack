import { describe, expect, it } from "bun:test";
import { hasPluginThatNeedsUpdate, incompatiblePluginsNotice } from "./upgrade-notice";

describe("hasPluginThatNeedsUpdate", () => {
  it("counts a plugin from 0.x that declares no range and fails to start", () => {
    expect(hasPluginThatNeedsUpdate({ skipped: [{ code: undefined }] })).toBe(true);
    expect(hasPluginThatNeedsUpdate({ skipped: [{ code: "CSP707" }] })).toBe(true);
    expect(hasPluginThatNeedsUpdate({ skipped: [{ code: "CSP106" }] })).toBe(true);
  });

  it("does not count a plugin that only waits for another one", () => {
    expect(hasPluginThatNeedsUpdate({ skipped: [{ code: "CSP112" }] })).toBe(false);
    expect(hasPluginThatNeedsUpdate({ skipped: [] })).toBe(false);
  });
});

describe("incompatiblePluginsNotice", () => {
  it("tells the administrator only while a plugin was skipped", async () => {
    let skipped = true;
    const notice = incompatiblePluginsNotice({ hasIncompatiblePlugins: () => skipped });
    expect(notice.kind).toBe("action");
    expect(notice.link?.href).toBe("/settings/plugins/events");
    expect(await notice.applies?.()).toBe(true);
    skipped = false;
    expect(await notice.applies?.()).toBe(false);
  });
});
