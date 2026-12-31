import { describe, expect, it, mock } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import { healthStatusAlertType } from "@checkstack/healthcheck-common";
import type { FollowSubject } from "@checkstack/notification-common";
import {
  createNotifySystemFollowersTool,
  createNotifySystemGroupFollowersTool,
} from "./notify-followers";
import { stubRpcClient } from "@checkstack/test-utils-backend";

const principal: AuthUser = {
  type: "application",
  id: "svc",
  name: "Svc",
  accessRules: ["notification.notification.operate"],
  teamIds: [],
};

function makeRpcClient() {
  const notifyMock = mock(async (_input: unknown) => ({ notifiedCount: 3 }));
  const rpcClient = stubRpcClient({
    forPlugin: () => ({
      notifyFollowers: notifyMock,
      getSystem: async () => ({ id: "sys-1", name: "API Gateway" }),
      listGroups: async () => [{ id: "grp-1", name: "Prod" }],
    }),
  });
  return { rpcClient, notifyMock };
}

describe("notify-follower tools", () => {
  it("system tool: metadata + dispatches the health alert type about the system", async () => {
    const tool = createNotifySystemFollowersTool();
    expect(tool.id).toBe("healthcheck.notifySystemFollowers");
    expect(tool.effect).toBe("mutate");
    expect(tool.requiredAccessRules).toEqual([
      "notification.notification.operate",
    ]);
    expect(typeof tool.dryRun).toBe("function");

    const { rpcClient, notifyMock } = makeRpcClient();
    const result = await tool.execute({
      input: {
        systemId: "sys-1",
        systemName: "API Gateway",
        title: "Degraded",
        body: "API Gateway is unhealthy",
        importance: "warning",
        actionLabel: "View",
        actionUrl: "https://x/sys-1",
      },
      principal,
      rpcClient,
    });

    expect(result).toEqual({ notifiedCount: 3 });
    const call = notifyMock.mock.calls[0]![0] as {
      alertTypeId: string;
      about: FollowSubject[];
      subjects: Array<{ kind: string; id: string; name: string }>;
      action?: { label: string; url: string };
    };
    expect(call.alertTypeId).toBe(healthStatusAlertType.id);
    expect(call.about).toEqual([
      { targetTypeId: "catalog.system", resourceKey: "sys-1" },
    ]);
    expect(call.subjects[0]).toMatchObject({
      kind: "catalog.system",
      id: "sys-1",
      name: "API Gateway",
    });
    expect(call.action).toEqual({ label: "View", url: "https://x/sys-1" });
  });

  it("system tool: dryRun summarizes without sending", async () => {
    const tool = createNotifySystemFollowersTool();
    const { rpcClient, notifyMock } = makeRpcClient();
    const preview = await tool.dryRun!({
      input: {
        systemId: "sys-1",
        title: "Hi",
        body: "Body",
      } as never,
      principal,
      rpcClient,
    });
    expect(preview.summary).toContain("API Gateway");
    expect(preview.summary).not.toContain("sys-1");
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it("group tool: dispatches about the group itself with a group subject", async () => {
    const tool = createNotifySystemGroupFollowersTool();
    expect(tool.id).toBe("healthcheck.notifySystemGroupFollowers");
    const { rpcClient, notifyMock } = makeRpcClient();
    await tool.execute({
      input: {
        groupId: "grp-1",
        groupName: "Prod",
        title: "Degraded",
        body: "A system in Prod is unhealthy",
      },
      principal,
      rpcClient,
    });
    const call = notifyMock.mock.calls[0]![0] as {
      alertTypeId: string;
      about: FollowSubject[];
      subjects: Array<{ kind: string; id: string }>;
    };
    expect(call.alertTypeId).toBe(healthStatusAlertType.id);
    expect(call.about).toEqual([
      { targetTypeId: "catalog.group", resourceKey: "grp-1" },
    ]);
    expect(call.subjects[0]).toMatchObject({ kind: "catalog.group", id: "grp-1" });
  });
});
