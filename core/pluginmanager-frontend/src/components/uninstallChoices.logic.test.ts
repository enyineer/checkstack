import { describe, expect, it } from "bun:test";
import { initialUninstallChoices } from "./uninstallChoices.logic";

describe("initialUninstallChoices", () => {
  it("keeps the plugin's data unless the user opts in", () => {
    expect(initialUninstallChoices()).toEqual({
      deleteSchema: false,
      deleteConfigs: false,
      cascade: false,
    });
  });

  it("returns a fresh object, so a choice never carries over", () => {
    const first = initialUninstallChoices();
    first.deleteSchema = true;
    expect(initialUninstallChoices().deleteSchema).toBe(false);
  });
});
