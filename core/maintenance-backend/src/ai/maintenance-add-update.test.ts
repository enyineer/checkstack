import { describe, expect, test, mock } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import { createMaintenanceAddUpdateTool } from "./maintenance-add-update";
import { createMockRpcClient, mockApi } from "@checkstack/test-utils-backend";
import { MaintenanceApi } from "@checkstack/maintenance-common";

const principal: AuthUser = {
  type: "user",
  id: "u1",
  accessRules: ["maintenance.maintenance.operate"],
};

function fakeRpcClient({
  addUpdate,
}: {
  addUpdate: ReturnType<typeof mock>;
}): RpcClient {
  return createMockRpcClient([mockApi(MaintenanceApi, { addUpdate })]);
}

describe("maintenance.addUpdate tool", () => {
  test("declares mutate effect + the operate rule", () => {
    const tool = createMaintenanceAddUpdateTool();
    expect(tool.name).toBe("maintenance.addUpdate");
    expect(tool.effect).toBe("mutate");
    expect(tool.requiredAccessRules).toEqual([
      "maintenance.maintenance.operate",
    ]);
    expect(typeof tool.dryRun).toBe("function");
  });

  test("dryRun summarizes without posting", async () => {
    const addUpdate = mock(() => Promise.resolve());
    const rpcClient = fakeRpcClient({ addUpdate });
    const tool = createMaintenanceAddUpdateTool();
    const preview = await tool.dryRun!({
      input: { maintenanceId: "m1", message: "Patching now" },
      principal,
      rpcClient,
    });
    expect(addUpdate).not.toHaveBeenCalled();
    expect(preview.summary).toContain("Patching now");
  });

  test("execute posts via addUpdate", async () => {
    const addUpdate = mock(() =>
      Promise.resolve({ id: "u1", maintenanceId: "m1", message: "Patching now" }),
    );
    const rpcClient = fakeRpcClient({ addUpdate });
    const tool = createMaintenanceAddUpdateTool();
    const result = await tool.execute({
      input: {
        maintenanceId: "m1",
        message: "Patching now",
        statusChange: "in_progress",
      },
      principal,
      rpcClient,
    });
    expect(addUpdate).toHaveBeenCalledWith({
      maintenanceId: "m1",
      message: "Patching now",
      statusChange: "in_progress",
    });
    expect(result.update.id).toBe("u1");
  });
});
