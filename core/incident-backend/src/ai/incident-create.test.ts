import { describe, expect, test, mock } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import type {
  CreateIncidentInput,
  IncidentWithSystems,
} from "@checkstack/incident-common";
import { createIncidentCreateTool } from "./incident-create";
import { createMockRpcClient, mockApi } from "@checkstack/test-utils-backend";
import { IncidentApi } from "@checkstack/incident-common";

const principal: AuthUser = {
  type: "user",
  id: "u1",
  accessRules: ["incident.incident.operate"],
};

const input: CreateIncidentInput = {
  title: "Checkout is down",
  severity: "critical",
  suppressNotifications: false,
  systemIds: ["sys1", "sys2"],
};

function fakeRpcClient({
  createIncident,
}: {
  createIncident: ReturnType<typeof mock>;
}): RpcClient {
  return createMockRpcClient([mockApi(IncidentApi, { createIncident })]);
}

describe("incident.create tool", () => {
  test("declares mutate effect + the operate rule", () => {
    const tool = createIncidentCreateTool();
    expect(tool.name).toBe("incident.create");
    expect(tool.effect).toBe("mutate");
    expect(tool.requiredAccessRules).toEqual(["incident.incident.operate"]);
    expect(typeof tool.dryRun).toBe("function");
  });

  test("dryRun returns a payload and NEVER creates", async () => {
    const createIncident = mock(() => Promise.resolve({}));
    const rpcClient = fakeRpcClient({ createIncident });
    const tool = createIncidentCreateTool();
    const preview = await tool.dryRun!({ input, principal, rpcClient });
    expect(createIncident).not.toHaveBeenCalled();
    expect(preview.summary).toContain("Checkout is down");
    expect(preview.payload).toEqual(input);
  });

  test("dryRun presents a minor incident as Informational but keeps the stored value", async () => {
    const rpcClient = fakeRpcClient({ createIncident: mock(() => Promise.resolve({})) });
    const tool = createIncidentCreateTool();
    const preview = await tool.dryRun!({
      input: { ...input, severity: "minor" },
      principal,
      rpcClient,
    });
    expect(preview.summary).toContain("Informational");
    expect(preview.summary).not.toContain("minor");
    expect(preview.payload).toEqual({ ...input, severity: "minor" });
  });

  test("execute (apply) creates via createIncident", async () => {
    const created: IncidentWithSystems = {
      id: "inc1",
      number: 1,
      reference: "INC-1",
      title: input.title,
      description: input.description,
      status: "investigating",
      severity: input.severity,
      suppressNotifications: input.suppressNotifications,
      healthOverride: null,
      systemIds: input.systemIds,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const createIncident = mock(() => Promise.resolve(created));
    const rpcClient = fakeRpcClient({ createIncident });
    const tool = createIncidentCreateTool();
    const result = await tool.execute({ input, principal, rpcClient });
    expect(createIncident).toHaveBeenCalledWith(input);
    expect(result.incident).toEqual(created);
  });
});
