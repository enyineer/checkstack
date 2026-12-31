import { describe, expect, it, mock } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { createIncidentAftermath } from "./aftermath";

type Deps = Parameters<typeof createIncidentAftermath>[0];

const incident = (systemIds: string[]) => ({
  id: "r1",
  title: "t",
  status: "investigating" as const,
  number: 1,
  reference: "INC-1",
  severity: "major" as const,
  healthOverride: null,
  suppressNotifications: false,
  createdAt: new Date(),
  updatedAt: new Date(),
  systemIds,
});

describe("incident aftermath", () => {
  it("refreshes and signals a system the incident no longer affects", async () => {
    const invalidateForMutation = mock(async (_args: { systemIds: readonly string[] }) => {});
    const broadcast = mock(async (_args: { payload: { systemIds: string[] } }) => {});
    const aftermath = createIncidentAftermath({
      signalService: { broadcast } as unknown as Deps["signalService"],
      catalogClient: {} as Deps["catalogClient"],
      notificationClient: {} as Deps["notificationClient"],
      authClient: {} as Deps["authClient"],
      logger: createMockLogger(),
      cache: { invalidateForMutation },
    });
    await aftermath.changed({
      before: incident(["kept", "removed"]),
      incident: incident(["kept"]),
    });
    expect(invalidateForMutation.mock.calls[0]?.[0].systemIds).toContain("removed");
    expect(broadcast.mock.calls[0]?.[0].payload.systemIds).toContain("removed");
  });
});
