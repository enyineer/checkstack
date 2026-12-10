import { describe, expect, test, mock } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import { createMaintenanceCloseTool } from "./maintenance-close";
import { createMockRpcClient, mockApi } from "@checkstack/test-utils-backend";
import { MaintenanceApi } from "@checkstack/maintenance-common";

const principal: AuthUser = {
  type: "user",
  id: "u1",
  accessRules: ["maintenance.maintenance.operate"],
};

function fakeRpcClient({
  closeMaintenance,
}: {
  closeMaintenance: ReturnType<typeof mock>;
}): RpcClient {
  return createMockRpcClient([mockApi(MaintenanceApi, { closeMaintenance })]);
}

describe("maintenance.close tool", () => {
  test("declares mutate effect + the operate rule", () => {
    const tool = createMaintenanceCloseTool();
    expect(tool.name).toBe("maintenance.close");
    expect(tool.effect).toBe("mutate");
    expect(tool.requiredAccessRules).toEqual([
      "maintenance.maintenance.operate",
    ]);
    expect(typeof tool.dryRun).toBe("function");
  });

  test("dryRun summarizes without closing", async () => {
    const closeMaintenance = mock(() => Promise.resolve());
    const rpcClient = fakeRpcClient({ closeMaintenance });
    const tool = createMaintenanceCloseTool();
    const preview = await tool.dryRun!({
      input: { id: "m1", message: "Done early" },
      principal,
      rpcClient,
    });
    expect(closeMaintenance).not.toHaveBeenCalled();
    expect(preview.summary).toContain("Done early");
  });

  test("execute closes via closeMaintenance", async () => {
    const closeMaintenance = mock(() =>
      Promise.resolve({ id: "m1", systemIds: ["s1"] }),
    );
    const rpcClient = fakeRpcClient({ closeMaintenance });
    const tool = createMaintenanceCloseTool();
    const result = await tool.execute({
      input: { id: "m1", message: "Done early" },
      principal,
      rpcClient,
    });
    expect(closeMaintenance).toHaveBeenCalledWith({
      id: "m1",
      message: "Done early",
    });
    expect(result.maintenance.id).toBe("m1");
  });
});
