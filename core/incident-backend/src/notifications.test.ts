import { describe, it, expect, mock, beforeEach } from "bun:test";
import {
  buildIncidentAbout,
  notifyAffectedSystems,
  removeIncidentFollowResource,
  upsertIncidentFollowResource,
} from "./notifications";
import {
  incidentAlertType,
  incidentCollapseKey,
  incidentTarget,
} from "@checkstack/incident-common";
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

describe("notifyAffectedSystems", () => {
  let mockCatalogClient: ReturnType<typeof createMockCatalogClient>;
  let mockNotificationClient: ReturnType<typeof createMockNotificationClient>;
  let mockLogger: ReturnType<typeof createMockLogger>;

  beforeEach(() => {
    mockCatalogClient = createMockCatalogClient();
    mockNotificationClient = createMockNotificationClient();
    mockLogger = createMockLogger();
  });

  describe("importance logic", () => {
    it("should use 'info' importance for resolved action regardless of severity", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "Test Incident",
        systemIds: ["sys-1"],
        action: "resolved",
        severity: "critical",
      });

      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          importance: "info",
        }),
      );
    });

    it("should use 'critical' importance for reopened action with critical severity", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "Test Incident",
        systemIds: ["sys-1"],
        action: "reopened",
        severity: "critical",
      });

      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          importance: "critical",
        }),
      );
    });

    it("should use 'warning' importance for created action with major severity", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "Test Incident",
        systemIds: ["sys-1"],
        action: "created",
        severity: "major",
      });

      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          importance: "warning",
        }),
      );
    });

    it("should use 'info' importance for updated action with minor severity", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "Test Incident",
        systemIds: ["sys-1"],
        action: "updated",
        severity: "minor",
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

  describe("action text", () => {
    it("titles use the incident name and action verb (no per-system suffix)", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "API Outage",
        systemIds: ["sys-1"],
        action: "created",
        severity: "minor",
      });

      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Incident reported: API Outage",
          body: expect.stringContaining("reported"),
        }),
      );
    });

    it("uses 'reopened' verb on reopen", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "API Outage",
        systemIds: ["sys-1"],
        action: "reopened",
        severity: "minor",
      });

      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Incident reopened: API Outage",
        }),
      );
    });
  });

  describe("bulking", () => {
    it("emits a single batched call regardless of how many affected systems", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "Test Incident",
        systemIds: ["sys-1", "sys-2", "sys-3"],
        action: "created",
        severity: "minor",
      });

      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledTimes(1);
      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          alertTypeId: incidentAlertType.id,
          about: [
            {
              targetTypeId: incidentTarget.id,
              resourceKey: "inc-1",
              parents: [sysRef("sys-1"), sysRef("sys-2"), sysRef("sys-3")],
            },
          ],
        }),
      );
    });

    it("deduplicates repeated system ids in the input list", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "Test Incident",
        systemIds: ["sys-1", "sys-1", "sys-2", "sys-2", "sys-1"],
        action: "created",
        severity: "minor",
      });

      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledTimes(1);
      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          about: [
            {
              targetTypeId: incidentTarget.id,
              resourceKey: "inc-1",
              parents: [sysRef("sys-1"), sysRef("sys-2")],
            },
          ],
        }),
      );
    });

    it("skips the call when there are no affected systems", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "Test Incident",
        systemIds: [],
        action: "created",
        severity: "minor",
      });

      expect(
        mockNotificationClient.notifyFollowers,
      ).not.toHaveBeenCalled();
    });
  });

  describe("subjects + collapseKey", () => {
    it("includes one subject per affected system with name + url", async () => {
      const systemNames = new Map([
        ["sys-1", "Production Database"],
        ["sys-2", "Cache Layer"],
      ]);

      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "DB Outage",
        systemIds: ["sys-1", "sys-2"],
        systemNames,
        action: "created",
        severity: "critical",
      });

      const call = (
        mockNotificationClient.notifyFollowers.mock
          .calls[0] as unknown as [
          { subjects?: Array<Record<string, unknown>> },
        ]
      )[0];
      expect(call?.subjects).toEqual([
        expect.objectContaining({
          kind: "catalog.system", // produced by createSystemSubject
          id: "sys-1",
          name: "Production Database",
          url: expect.stringContaining("sys-1"),
        }),
        expect.objectContaining({
          kind: "catalog.system", // produced by createSystemSubject
          id: "sys-2",
          name: "Cache Layer",
        }),
      ]);
    });

    it("falls back to systemId for the subject name when no map is provided", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "Test Incident",
        systemIds: ["sys-1"],
        action: "resolved",
        severity: "minor",
      });

      const call = (
        mockNotificationClient.notifyFollowers.mock
          .calls[0] as unknown as [
          { subjects?: Array<Record<string, unknown>> },
        ]
      )[0];
      expect(call?.subjects?.[0]?.name).toBe("sys-1");
    });

    it("uses a stable collapseKey derived from the incident id", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
      notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-42",
        incidentTitle: "Test Incident",
        systemIds: ["sys-1"],
        action: "created",
        severity: "minor",
      });

      expect(
        mockNotificationClient.notifyFollowers,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          collapseKey: incidentCollapseKey("inc-42"),
        }),
      );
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
        incidentId: "inc-1",
        incidentTitle: "API Outage",
        systemIds: ["sys-1"],
        action: "updated",
        severity: "minor",
        updateMessage: "Rolled back the bad deploy, monitoring recovery.",
      });

      expect(bodyOf()).toContain(
        "\n\nRolled back the bad deploy, monitoring recovery.",
      );
    });

    it("PRESERVES authored markdown so a link renders (the reported bug)", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
        notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "API Outage",
        systemIds: ["sys-1"],
        action: "updated",
        severity: "minor",
        updateMessage: "See [the status page](https://example.com/s/1) **now**",
      });

      const body = bodyOf();
      expect(body).toContain("[the status page](https://example.com/s/1)");
      expect(body).toContain("**now**");
      expect(body).not.toContain("\\[the status page\\]");
    });

    it("strips non-whitespace control characters (ESC/NUL/BEL/DEL)", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
        notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "API Outage",
        systemIds: ["sys-1"],
        action: "updated",
        severity: "minor",
        updateMessage: "before\u001B\u0000\u0007\u007Fafter",
      });

      const body = bodyOf();
      expect(body).toContain("\n\nbeforeafter");
      expect(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/u.test(body.split("\n\n").at(-1) ?? "")).toBe(false);
    });

    it("preserves multi-line structure instead of collapsing to one line", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
        notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "API Outage",
        systemIds: ["sys-1"],
        action: "updated",
        severity: "minor",
        updateMessage: "- rolled back\n- monitoring",
      });

      expect(bodyOf()).toContain("\n\n- rolled back\n- monitoring");
    });

    it("truncates an over-long message to a bounded length", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
        notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "API Outage",
        systemIds: ["sys-1"],
        action: "updated",
        severity: "minor",
        updateMessage: "a".repeat(1000),
      });

      const block = bodyOf().split("\n\n").at(-1) ?? "";
      expect(block.endsWith("...")).toBe(true);
      expect(block.length).toBeLessThanOrEqual(503);
    });

    it("appends no extra block for a blank/whitespace message", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
        notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "API Outage",
        systemIds: ["sys-1"],
        action: "updated",
        severity: "minor",
        updateMessage: "   \n  ",
      });

      // No suffix -> the body is a single paragraph with no block separator.
      expect(bodyOf().includes("\n\n")).toBe(false);
    });

    it("appends nothing when no message is provided", async () => {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
        notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "API Outage",
        systemIds: ["sys-1"],
        action: "created",
        severity: "minor",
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
        incidentId: "inc-1",
        incidentTitle: "Test Incident",
        systemIds: ["sys-1"],
        action: "created",
        severity: "minor",
      });

      expect(mockLogger.warn).toHaveBeenCalled();
    });
  });
});

/**
 * The REAL notification body build, not just the converter.
 *
 * `update-message.test.ts` proves the sanitizer strips the mention scheme and
 * `mention-leak.test.ts` proves each channel converter is faithful. Neither
 * proves that THIS function actually routes the update message through the
 * sanitizer - a caller that interpolated `updateMessage` directly would pass
 * both of those suites and still ship the internal URI to every follower.
 */
describe("notifyAffectedSystems does not leak the mention scheme", () => {
  const bodyOf = (client: ReturnType<typeof createMockNotificationClient>) => {
    const payload = (
      client.notifyFollowers.mock.calls[0] as unknown[] | undefined
    )?.[0] as { body?: string } | undefined;
    return payload?.body ?? "";
  };

  it("flattens a mention in the update message to its label", async () => {
    const mockCatalog = createMockCatalogClient();
    const mockNotify = createMockNotificationClient();
    const logger = createMockLogger();

    await notifyAffectedSystems({
      catalogClient: mockCatalog as never,
      notificationClient: mockNotify as never,
      authClient: { listPrivateObjectIds: async () => [] } as never,
      logger: logger as never,
      incidentId: "inc-1",
      incidentTitle: "Checkout errors",
      systemIds: ["sys-1"],
      action: "updated",
      severity: "major",
      updateMessage:
        "Rolled back. See [Database upgrade](checkstack:maintenance/9f1c-abc).",
    });

    const body = bodyOf(mockNotify);
    expect(body).not.toContain("checkstack:");
    expect(body).toContain("Database upgrade");
  });

  it("keeps an ordinary link in the update message intact", async () => {
    const mockCatalog = createMockCatalogClient();
    const mockNotify = createMockNotificationClient();
    const logger = createMockLogger();

    await notifyAffectedSystems({
      catalogClient: mockCatalog as never,
      notificationClient: mockNotify as never,
      authClient: { listPrivateObjectIds: async () => [] } as never,
      logger: logger as never,
      incidentId: "inc-1",
      incidentTitle: "Checkout errors",
      systemIds: ["sys-1"],
      action: "updated",
      severity: "major",
      updateMessage: "See [the runbook](https://example.com/rb).",
    });

    expect(bodyOf(mockNotify)).toContain("https://example.com/rb");
  });
});

describe("incident notification threads", () => {
  let mockCatalogClient: ReturnType<typeof createMockCatalogClient>;
  let mockNotificationClient: ReturnType<typeof createMockNotificationClient>;
  let mockLogger: ReturnType<typeof createMockLogger>;

  beforeEach(() => {
    mockCatalogClient = createMockCatalogClient();
    mockNotificationClient = createMockNotificationClient();
    mockLogger = createMockLogger();
  });

  describe("threads and acknowledge button", () => {
    async function send(action: "created" | "updated" | "resolved" | "reopened") {
      await notifyAffectedSystems({
        catalogClient: mockCatalogClient as never,
        notificationClient: mockNotificationClient as never,
        authClient: { listPrivateObjectIds: async () => [] } as never,
        logger: mockLogger as never,
        incidentId: "inc-1",
        incidentTitle: "DB down",
        systemIds: ["sys-1", "sys-1", "sys-2"],
        action,
        severity: "major",
      });
      return (
        mockNotificationClient.notifyFollowers.mock.calls[0] as unknown[]
      )[0] as {
        stage: string;
        thread: { event: string };
        acknowledge?: { actionId: string; params: { systemIds: string[] } };
      };
    }

    it("maps incident actions to thread events", async () => {
      expect((await send("created")).thread.event).toBe("start");
    });

    it("updates and reopens reply in the thread", async () => {
      expect((await send("updated")).thread.event).toBe("update");
    });

    it("resolution closes the thread and carries no acknowledge button", async () => {
      const call = await send("resolved");
      expect(call.thread.event).toBe("resolve");
      expect(call.acknowledge).toBeUndefined();
    });

    it("says only the resolution is over, for channels that leave that out", async () => {
      const stages: string[] = [];
      for (const action of ["created", "updated", "resolved", "reopened"] as const) {
        mockNotificationClient.notifyFollowers.mockClear();
        stages.push((await send(action)).stage);
      }
      expect(stages).toEqual(["opened", "update", "over", "opened"]);
    });

    it("offers triage.acknowledge for the deduplicated affected systems", async () => {
      const call = await send("created");
      expect(call.acknowledge).toEqual({
        actionId: "triage.acknowledge",
        params: { systemIds: ["sys-1", "sys-2"] },
      });
    });
  });
});

describe("buildIncidentAbout", () => {
  it("is the incident with its deduplicated affected systems as parents", () => {
    expect(
      buildIncidentAbout({
        incidentId: "inc-7",
        systemIds: ["sys-a", "sys-b", "sys-a"],
      }),
    ).toEqual([
      {
        targetTypeId: incidentTarget.id,
        resourceKey: "inc-7",
        parents: [sysRef("sys-a"), sysRef("sys-b")],
      },
    ]);
  });

  it("names the incident target and the catalog system target", () => {
    expect(incidentTarget.id).toBe("incident.incident");
    expect(catalogSystemTarget.id).toBe("catalog.system");
  });
});

describe("incident follow resource lifecycle", () => {
  it("removes the deleted incident's follow resource", async () => {
    const removeNotificationResource = mock(() =>
      Promise.resolve({ removedFollows: 2 }),
    );
    await removeIncidentFollowResource({
      notificationClient: { removeNotificationResource } as never,
      logger: createMockLogger() as never,
      incidentId: "inc-9",
    });
    expect(removeNotificationResource).toHaveBeenCalledWith({
      targetTypeId: "incident.incident",
      resourceKey: "inc-9",
    });
  });

  it("logs and swallows a failed removal (best effort)", async () => {
    const logger = createMockLogger();
    const removeNotificationResource = mock(() =>
      Promise.reject(new Error("down")),
    );
    await removeIncidentFollowResource({
      notificationClient: { removeNotificationResource } as never,
      logger: logger as never,
      incidentId: "inc-9",
    });
    expect(logger.warn).toHaveBeenCalled();
  });

  it("upserts the incident title as the follow label", async () => {
    const upsertNotificationResource = mock(() =>
      Promise.resolve({ success: true }),
    );
    await upsertIncidentFollowResource({
      notificationClient: { upsertNotificationResource } as never,
      logger: createMockLogger() as never,
      incidentId: "inc-9",
      title: "DB down",
    });
    expect(upsertNotificationResource).toHaveBeenCalledWith({
      targetTypeId: "incident.incident",
      resource: { resourceKey: "inc-9", displayLabel: "DB down" },
    });
  });
});

describe("what readers without an account are told", () => {
  const externalBody = async ({
    privateIds = async () => [],
    ...input
  }: {
    action: "updated" | "resolved";
    updateVisibility?: "public" | "logged_in";
    privateIds?: () => Promise<string[]>;
  }) => {
    const notify = createMockNotificationClient();
    await notifyAffectedSystems({
      catalogClient: createMockCatalogClient() as never,
      notificationClient: notify as never,
      authClient: { listPrivateObjectIds: privateIds } as never,
      logger: createMockLogger() as never,
      incidentId: "x-1",
      incidentTitle: "Checkout",
      systemIds: ["sys-1"],
      severity: "major",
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
    const body = await externalBody({ action: "resolved", updateVisibility });
    expect(body).toContain("has been resolved.");
    expect(body).not.toContain("customer X");
  });

  it("nothing about a private incident, or while its privacy cannot be read", async () => {
    for (const privateIds of [
      async () => ["x-1"],
      async () => {
        throw new Error("auth is down");
      },
    ]) {
      expect(await externalBody({ action: "resolved", privateIds })).toBeNull();
    }
  });
});
