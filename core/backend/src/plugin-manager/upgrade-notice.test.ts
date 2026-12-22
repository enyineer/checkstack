import { describe, expect, it } from "bun:test";
import { incompatiblePluginsNotice } from "./upgrade-notice";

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
