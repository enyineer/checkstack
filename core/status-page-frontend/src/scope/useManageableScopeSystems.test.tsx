import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { statusPageAccess } from "@checkstack/status-page-common";

const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { useManageableScopeSystems } = await import("./useManageableScopeSystems");

const systemManage = {
  pluginId: "catalog",
  id: "system.manage",
} as unknown as NonNullable<
  Parameters<typeof useManageableScopeSystems>[0]["systemAccess"]
>["accessRule"];
const systemAccess = {
  accessRule: systemManage,
  objectType: "catalog.system" as never,
};
const systems = [
  { id: "a", name: "Alpha" },
  { id: "b", name: "Beta" },
];
const PAGE_MANAGE = `${statusPageAccess.page.manage.pluginId}.${statusPageAccess.page.manage.id}`;

function offered({
  access,
  keepIds = [],
}: {
  access: typeof systemAccess | undefined;
  keepIds?: string[];
}): string[] {
  let result: string[] = [];
  const Probe = () => {
    result = useManageableScopeSystems({
      systems,
      systemAccess: access,
      keepIds,
    }).systems.map((s) => s.id);
    return null;
  };
  render(<Probe />);
  return result;
}

describe("useManageableScopeSystems", () => {
  beforeEach(() => {
    cleanup();
    harness.reset();
  });

  it("offers only the systems the caller can manage, plus the ones already on the page", () => {
    // The caller holds nothing: no per-system access at all.
    expect(offered({ access: systemAccess })).toEqual([]);
    expect(offered({ access: systemAccess, keepIds: ["b"] })).toEqual(["b"]);
  });

  it("offers every system to a global system manager", () => {
    harness.hold(["catalog.system.manage"]);
    expect(offered({ access: systemAccess })).toEqual(["a", "b"]);
  });

  it("offers every system to the holder of the page manage rule", () => {
    harness.hold([PAGE_MANAGE]);
    expect(offered({ access: systemAccess })).toEqual(["a", "b"]);
  });

  it("offers everything when the system owner contributed no access rule", () => {
    expect(offered({ access: undefined })).toEqual(["a", "b"]);
  });
});
