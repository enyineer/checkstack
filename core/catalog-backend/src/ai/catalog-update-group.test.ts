import { describe, expect, test, mock } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import { createCatalogUpdateGroupTool } from "./catalog-update-group";
import { createMockRpcClient, mockApi } from "@checkstack/test-utils-backend";
import { CatalogApi } from "@checkstack/catalog-common";

const principal: AuthUser = {
  type: "user",
  id: "u1",
  accessRules: ["catalog.system.manage", "catalog.group.manage"],
};

const group = {
  id: "grp1",
  name: "Payments",
  systemIds: [],
  sortOrder: 0,
  metadata: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function fakeRpcClient({
  listGroups,
  updateGroup,
}: {
  listGroups: ReturnType<typeof mock>;
  updateGroup: ReturnType<typeof mock>;
}): RpcClient {
  return createMockRpcClient([mockApi(CatalogApi, { listGroups, updateGroup })]);
}

describe("catalog.updateGroup tool", () => {
  test("declares mutate effect + the group manage rule", () => {
    const tool = createCatalogUpdateGroupTool();
    expect(tool.name).toBe("catalog.updateGroup");
    expect(tool.effect).toBe("mutate");
    expect(tool.requiredAccessRules).toEqual(["catalog.group.manage"]);
    expect(typeof tool.dryRun).toBe("function");
  });

  test("dryRun resolves the target via listGroups + returns a diff", async () => {
    const listGroups = mock(() => Promise.resolve([group]));
    const updateGroup = mock(() => Promise.resolve(group));
    const rpcClient = fakeRpcClient({ listGroups, updateGroup });
    const tool = createCatalogUpdateGroupTool();
    const preview = await tool.dryRun!({
      input: { id: "grp1", data: { name: "Billing" } },
      principal,
      rpcClient,
    });
    expect(updateGroup).not.toHaveBeenCalled();
    expect(preview.summary).toContain("Payments");
    expect(preview.diff).toEqual([
      { path: "name", before: "Payments", after: "Billing" },
    ]);
  });

  test("dryRun throws a clear error when the id is unknown", async () => {
    const rpcClient = fakeRpcClient({
      listGroups: mock(() => Promise.resolve([group])),
      updateGroup: mock(),
    });
    const tool = createCatalogUpdateGroupTool();
    await expect(
      tool.dryRun!({
        input: { id: "nope", data: { name: "x" } },
        principal,
        rpcClient,
      }),
    ).rejects.toThrow(/No group found/);
  });

  test("execute (apply) updates via updateGroup", async () => {
    const updateGroup = mock(() => Promise.resolve(group));
    const rpcClient = fakeRpcClient({
      listGroups: mock(() => Promise.resolve([group])),
      updateGroup,
    });
    const tool = createCatalogUpdateGroupTool();
    const input = { id: "grp1", data: { name: "Billing" } };
    const result = await tool.execute({ input, principal, rpcClient });
    expect(updateGroup).toHaveBeenCalledWith(input);
    expect(result).toEqual({ group });
  });
});
