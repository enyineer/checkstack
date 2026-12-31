import { describe, expect, it } from "bun:test";
import { UpdatesSettingsSchema, updatesSettings } from "./update-check-settings";

describe("update check settings", () => {
  it("defaults to enabled, the stable line and admin notifications", () => {
    expect(updatesSettings.default).toEqual({
      enabled: true,
      releaseLine: "stable",
      notifyAdmins: true,
    });
    expect(UpdatesSettingsSchema.parse({})).toEqual({
      enabled: true,
      releaseLine: "stable",
      notifyAdmins: true,
    });
  });

  it("keeps the persisted config id and procedure names", () => {
    expect(updatesSettings.id).toBe("updates");
    expect(updatesSettings.names).toEqual({
      get: "getUpdatesSettings",
      update: "updateUpdatesSettings",
    });
  });
});
