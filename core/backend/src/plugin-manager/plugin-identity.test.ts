import { describe, expect, it } from "bun:test";
import { testPluginMetadata } from "@checkstack/common";
import {
  assertIdsFree,
  findIdOwner,
  hostPluginMetadata,
  isBuiltinPluginId,
} from "./plugin-identity";

const installed = [{ packageName: "@acme/feeds", pluginId: "feeds" }];

describe("who owns a plugin id", () => {
  it("built-in ids belong to the platform, loaded or not", () => {
    expect(isBuiltinPluginId({ pluginId: "healthcheck" })).toBe(true);
    expect(
      findIdOwner({ pluginId: "healthcheck", packageName: "@acme/x", installed: [] }),
    ).toEqual({ pluginId: "healthcheck", packageName: undefined });
  });

  it("an installed id belongs to the package that has it, siblings included", () => {
    const owner = (packageName: string, siblings: string[] = []) =>
      findIdOwner({ pluginId: "feeds", packageName, siblings, installed })?.packageName;
    expect(owner("@other/feeds")).toBe("@acme/feeds");
    expect(owner("@acme/feeds")).toBeUndefined();
    expect(owner("@acme/feeds-backend", ["@acme/feeds"])).toBeUndefined();
  });

  it("refuses a former id of another package, but not a built-in id being given up", () => {
    const check = (previousPluginIds: string[]) => () =>
      assertIdsFree({ pluginId: "new", previousPluginIds, packageName: "@x/new", installed });
    expect(check(["feeds"])).toThrow("belongs to the installed package '@acme/feeds'");
    expect(check(["healthcheck"])).not.toThrow();
  });
});

describe("hostPluginMetadata", () => {
  it("trusts how a package got here, not its name or its claim", () => {
    const firstParty = (args: { packageName?: string; runtimeInstalled: boolean }) =>
      hostPluginMetadata({
        metadata: testPluginMetadata({ pluginId: "x", firstParty: true }),
        packageName: args.packageName,
        runtimeInstalled: args.runtimeInstalled,
      }).firstParty;
    expect(firstParty({ packageName: "@checkstack/x-backend", runtimeInstalled: false })).toBe(true);
    expect(firstParty({ packageName: "@checkstack/x-backend", runtimeInstalled: true })).toBe(false);
    expect(firstParty({ packageName: "@acme/x", runtimeInstalled: false })).toBe(false);
    expect(firstParty({ runtimeInstalled: false })).toBe(false);
  });
});
