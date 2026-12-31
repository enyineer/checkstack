import { describe, expect, it, mock } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { createMaintenanceAftermath } from "./aftermath";

type Deps = Parameters<typeof createMaintenanceAftermath>[0];

const maintenance = (systemIds: string[]) => ({
  id: "r1",
  title: "t",
  status: "scheduled" as const,
  startAt: new Date(),
  endAt: new Date(),
  suppressNotifications: false,
  createdAt: new Date(),
  updatedAt: new Date(),
  systemIds,
});

describe("maintenance aftermath", () => {
  it("refreshes and signals a system the maintenance no longer affects", async () => {
    const invalidateForMutation = mock(async (_args: { systemIds: readonly string[] }) => {});
    const broadcast = mock(async (_args: { payload: { systemIds: string[] } }) => {});
    const aftermath = createMaintenanceAftermath({
      signalService: { broadcast } as unknown as Deps["signalService"],
      catalogClient: {} as Deps["catalogClient"],
      notificationClient: {} as Deps["notificationClient"],
      authClient: {} as Deps["authClient"],
      logger: createMockLogger(),
      cache: { invalidateForMutation },
    });
    await aftermath.changed({
      before: maintenance(["kept", "removed"]),
      maintenance: maintenance(["kept"]),
    });
    expect(invalidateForMutation.mock.calls[0]?.[0].systemIds).toContain("removed");
    expect(broadcast.mock.calls[0]?.[0].payload.systemIds).toContain("removed");
  });
});
