import { describe, it, expect, mock, beforeEach } from "bun:test";
import {
  buildMaintenanceAbout,
  notifyAffectedSystems,
  removeMaintenanceFollowResource,
  upsertMaintenanceFollowResource,
} from "./notifications";
import {
  maintenanceAlertType,
  maintenanceCollapseKey,
  maintenanceTarget,
} from "@checkstack/maintenance-common";
import { catalogSystemTarget } from "@checkstack/catalog-common";

const sysRef = (id: string) => ({
  targetTypeId: catalogSystemTarget.id,
  resourceKey: id,
});

function createMockCatalogClient() {
  return {
    listSystemGroups: mock(() => Promise.resolve([])),
  };
}

function createMockNotificationClient() {
  return {
    notifyFollowers: mock(() =>
      Promise.resolve({ notifiedCount: 0 }),
    ),
  };
}

function createMockLogger() {
  return {
    warn: mock(() => {}),
    error: mock(() => {}),
    info: mock(() => {}),
    debug: mock(() => {}),
  };
}

describe("notifyAffectedSystems (maintenance)", () => {
  let mockCatalogClient: ReturnType<typeof createMockCatalogClient>;
  let mockNotificationClient: ReturnType<typeof createMockNotificationClient>;
  let mockLogger: ReturnType<typeof createMockLogger>;

  beforeEach(() => {
    mockCatalogClient = createMockCatalogClient();
    mockNotificationClient = createMockNotificationClient();
    mockLogger = createMockLogger();
  });

  describe("title + body", () => {
    it("titles use the maintenance name and action verb (no per-system suffix)", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        maintenanceId: "maint-1",
        maintenanceTitle: "DB Upgrade",
        systemIds: ["sys-1"],
        action: "created",
      });

      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Maintenance scheduled: DB Upgrade",
          body: expect.stringContaining(`**"DB Upgrade"**`),
        }),
      );
    });
  });

  describe("action text mapping", () => {
    it("uses 'scheduled' for created action", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        maintenanceId: "maint-1",
        maintenanceTitle: "Test",
        systemIds: ["sys-1"],
        action: "created",
      });

      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          title: expect.stringContaining("scheduled"),
        }),
      );
    });

    it("uses 'completed' for completed action", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        maintenanceId: "maint-1",
        maintenanceTitle: "Test",
        systemIds: ["sys-1"],
        action: "completed",
      });

      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          title: expect.stringContaining("completed"),
        }),
      );
    });
  });

  describe("importance", () => {
    it("always uses 'info' importance", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        maintenanceId: "maint-1",
        maintenanceTitle: "Test",
        systemIds: ["sys-1"],
        action: "started",
      });

      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          importance: "info",
        }),
      );
    });
  });

  describe("bulking + subjects + collapseKey", () => {
    it("emits a single batched call regardless of how many affected systems", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        maintenanceId: "maint-1",
        maintenanceTitle: "Test",
        systemIds: ["sys-1", "sys-2", "sys-3", "sys-2"],
        action: "created",
      });

      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledTimes(1);
      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          alertTypeId: maintenanceAlertType.id,
          about: [
            {
              targetTypeId: maintenanceTarget.id,
              resourceKey: "maint-1",
              parents: [sysRef("sys-1"), sysRef("sys-2"), sysRef("sys-3")],
            },
          ],
        }),
      );
    });

    it("uses a stable collapseKey derived from the maintenance id", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        maintenanceId: "maint-42",
        maintenanceTitle: "Test",
        systemIds: ["sys-1"],
        action: "started",
      });

      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          collapseKey: maintenanceCollapseKey("maint-42"),
        }),
      );
    });

    it("includes one subject per affected system", async () => {
      const systemNames = new Map([
        ["sys-1", "API Gateway"],
        ["sys-2", "Database"],
      ]);

      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        maintenanceId: "maint-1",
        maintenanceTitle: "Test",
        systemIds: ["sys-1", "sys-2"],
        systemNames,
        action: "created",
      });

      const call = (
        mockNotificationClient.notifyFollowers.mock
          .calls[0] as unknown as [
          { subjects?: Array<Record<string, unknown>> },
        ]
      )[0];
      expect(call?.subjects).toHaveLength(2);
      expect(call?.subjects?.[0]).toMatchObject({
        kind: "catalog.system",
        id: "sys-1",
        name: "API Gateway",
      });
    });
  });

  describe("update message in body", () => {
    const bodyOf = () =>
      (
        mockNotificationClient.notifyFollowers.mock
          .calls[0] as unknown as [{ body?: string }]
      )[0]?.body ?? "";

    it("appends the update message as its own markdown block", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
        notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        maintenanceId: "maint-1",
        maintenanceTitle: "DB Upgrade",
        systemIds: ["sys-1"],
        action: "updated",
        updateMessage: "Patch applied, verifying replicas.",
      });

      expect(bodyOf()).toContain("\n\nPatch applied, verifying replicas.");
    });

    it("PRESERVES authored markdown so a link renders (the reported bug)", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
        notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        maintenanceId: "maint-1",
        maintenanceTitle: "DB Upgrade",
        systemIds: ["sys-1"],
        action: "updated",
        updateMessage: "See [the details](https://example.com/m/1) here",
      });

      const body = bodyOf();
      expect(body).toContain("[the details](https://example.com/m/1)");
      expect(body).not.toContain("\\[the details\\]");
    });

    it("truncates an over-long message to a bounded length", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
        notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        maintenanceId: "maint-1",
        maintenanceTitle: "DB Upgrade",
        systemIds: ["sys-1"],
        action: "updated",
        updateMessage: "a".repeat(1000),
      });

      const block = bodyOf().split("\n\n").at(-1) ?? "";
      expect(block.endsWith("...")).toBe(true);
      expect(block.length).toBeLessThanOrEqual(503);
    });

    it("appends nothing when no message is provided", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
        notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        maintenanceId: "maint-1",
        maintenanceTitle: "DB Upgrade",
        systemIds: ["sys-1"],
        action: "created",
      });

      expect(bodyOf().includes("\n\n")).toBe(false);
    });
  });

  describe("error handling", () => {
    it("logs a warning but does not throw when the notify call fails", async () => {
      mockNotificationClient.notifyFollowers.mockRejectedValue(
        new Error("Network error"),
      );

      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        maintenanceId: "maint-1",
        maintenanceTitle: "Test",
        systemIds: ["sys-1"],
        action: "created",
      });

      expect(mockLogger.warn).toHaveBeenCalled();
    });
  });
});

/**
 * The REAL notification body build. See the incident-backend twin: the
 * sanitizer and converter suites cannot prove that THIS caller routes the
 * update message through the sanitizer at all.
 */
describe("notifyAffectedSystems does not leak the mention scheme", () => {
  it("flattens a mention in the update message to its label", async () => {
    const catalog = createMockCatalogClient();
    const notify = createMockNotificationClient();
    const logger = createMockLogger();

    await notifyAffectedSystems({
      catalogClient: catalog as never,
      notificationClient: notify as never,
      authClient: { listPrivateObjectIds: async () => [] } as never,
      logger: logger as never,
      maintenanceId: "maint-1",
      maintenanceTitle: "DB Upgrade",
      systemIds: ["sys-1"],
      action: "updated",
      updateMessage:
        "Blocked by [Checkout errors](checkstack:incident/9f1c-abc).",
    });

    const payload = (
      notify.notifyFollowers.mock.calls[0] as unknown[] | undefined
    )?.[0] as { body?: string } | undefined;
    expect(payload?.body ?? "").not.toContain("checkstack:");
    expect(payload?.body ?? "").toContain("Checkout errors");
  });
});

describe("maintenance notification threads", () => {
  let mockCatalogClient: ReturnType<typeof createMockCatalogClient>;
  let mockNotificationClient: ReturnType<typeof createMockNotificationClient>;
  let mockLogger: ReturnType<typeof createMockLogger>;

  beforeEach(() => {
    mockCatalogClient = createMockCatalogClient();
    mockNotificationClient = createMockNotificationClient();
    mockLogger = createMockLogger();
  });

  describe("thread events", () => {
    const cases = [
      ["created", "start", "opened"],
      ["updated", "update", "update"],
      ["started", "update", "update"],
      ["completed", "resolve", "over"],
    ] as const;
    for (const [action, event, stage] of cases) {
      it(`${action} is thread event ${event} and has no acknowledge button`, async () => {
        await notifyAffectedSystems({
          catalogClient: mockCatalogClient as never,
          notificationClient: mockNotificationClient as never,
          authClient: { listPrivateObjectIds: async () => [] } as never,
          logger: mockLogger as never,
          maintenanceId: "maint-1",
          maintenanceTitle: "DB Upgrade",
          systemIds: ["sys-1"],
          action,
        });
        const call = (
          mockNotificationClient.notifyFollowers.mock
            .calls[0] as unknown[]
        )[0] as { stage: string; thread: { event: string }; acknowledge?: unknown };
        expect(call.stage).toBe(stage);
        expect(call.thread.event).toBe(event);
        expect(call.acknowledge).toBeUndefined();
      });
    }
  });
});

describe("buildMaintenanceAbout", () => {
  it("is the maintenance with its deduplicated affected systems as parents", () => {
    expect(
      buildMaintenanceAbout({
        maintenanceId: "m-7",
        systemIds: ["sys-a", "sys-b", "sys-a"],
      }),
    ).toEqual([
      {
        targetTypeId: "maintenance.maintenance",
        resourceKey: "m-7",
        parents: [sysRef("sys-a"), sysRef("sys-b")],
      },
    ]);
  });
});

describe("maintenance follow resource lifecycle", () => {
  it("removes the deleted maintenance's follow resource", async () => {
    const removeNotificationResource = mock(() =>
      Promise.resolve({ removedFollows: 1 }),
    );
    await removeMaintenanceFollowResource({
      notificationClient: { removeNotificationResource } as never,
      logger: createMockLogger() as never,
      maintenanceId: "m-9",
    });
    expect(removeNotificationResource).toHaveBeenCalledWith({
      targetTypeId: "maintenance.maintenance",
      resourceKey: "m-9",
    });
  });

  it("logs and swallows a failed removal (best effort)", async () => {
    const logger = createMockLogger();
    await removeMaintenanceFollowResource({
      notificationClient: {
        removeNotificationResource: mock(() => Promise.reject(new Error("down"))),
      } as never,
      logger: logger as never,
      maintenanceId: "m-9",
    });
    expect(logger.warn).toHaveBeenCalled();
  });

  it("upserts the maintenance title as the follow label", async () => {
    const upsertNotificationResource = mock(() =>
      Promise.resolve({ success: true }),
    );
    await upsertMaintenanceFollowResource({
      notificationClient: { upsertNotificationResource } as never,
      logger: createMockLogger() as never,
      maintenanceId: "m-9",
      title: "DB upgrade",
    });
    expect(upsertNotificationResource).toHaveBeenCalledWith({
      targetTypeId: "maintenance.maintenance",
      resource: { resourceKey: "m-9", displayLabel: "DB upgrade" },
    });
  });
});

describe("what readers without an account are told", () => {
  const externalBody = async ({
    privateIds = async () => [],
    ...input
  }: {
    action: "updated" | "completed";
    updateVisibility?: "public" | "logged_in";
    privateIds?: () => Promise<string[]>;
  }) => {
    const notify = createMockNotificationClient();
    await notifyAffectedSystems({
      catalogClient: createMockCatalogClient() as never,
      notificationClient: notify as never,
      authClient: { listPrivateObjectIds: privateIds } as never,
      logger: createMockLogger() as never,
      maintenanceId: "x-1",
      maintenanceTitle: "Checkout",
      systemIds: ["sys-1"],
      updateMessage: "customer X",
      ...input,
    });
    const [payload] = notify.notifyFollowers.mock.calls[0] as unknown as [
      { body: string; externalBody: string | null },
    ];
    // Followers with an account always get the message.
    expect(payload.body).toContain("customer X");
    return payload.externalBody;
  };

  it("the same body for a public update", async () => {
    expect(await externalBody({ action: "updated" })).toContain("customer X");
  });

  it("nothing for a signed-in-only note, and only the status when it changed one", async () => {
    const updateVisibility = "logged_in";
    expect(await externalBody({ action: "updated", updateVisibility })).toBeNull();
    const body = await externalBody({ action: "completed", updateVisibility });
    expect(body).toContain("has been completed.");
    expect(body).not.toContain("customer X");
  });

  it("nothing about a private maintenance, or while its privacy cannot be read", async () => {
    for (const privateIds of [
      async () => ["x-1"],
      async () => {
        throw new Error("auth is down");
      },
    ]) {
      expect(await externalBody({ action: "completed", privateIds })).toBeNull();
    }
  });
});
