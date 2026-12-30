/**
 * The confirm card's `ai.names` against REAL routers on a real Postgres: a wrong
 * `items` or label path, or a read that does not page, shows "Unknown <thing>"
 * here instead of the record's name. Run with `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import {
  adminPrincipal,
  callRouter,
  createFakeCacheManager,
  createMockLogger,
  isIntegrationEnabled,
  stubRpcClient,
  withTestDb,
  type TestDb,
} from "../core/test-utils-backend/src/index.ts";
import { isContractProcedure } from "@orpc/contract";
import { incidentContract } from "../core/incident-common/src/rpc-contract.ts";
import { notificationContract } from "../core/notification-common/src/rpc-contract.ts";
import { catalogContract } from "../core/catalog-common/src/rpc-contract.ts";
import { gitopsContract } from "../core/gitops-common/src/rpc-contract.ts";
import { namingContextOf } from "../core/ai-backend/src/projection.ts";
import { namePreview } from "../core/ai-backend/src/preview-names.ts";
import * as incidentSchema from "../core/incident-backend/src/schema.ts";
import { IncidentService } from "../core/incident-backend/src/service.ts";
import { createRouter as createIncidentRouter } from "../core/incident-backend/src/router.ts";
import { createIncidentCache } from "../core/incident-backend/src/cache.ts";
import * as notificationSchema from "../core/notification-backend/src/schema.ts";
import { createNotificationRouter } from "../core/notification-backend/src/router.ts";
import { createNotificationCache } from "../core/notification-backend/src/cache.ts";
import { createTeamChannelService } from "../core/notification-backend/src/team-channels.ts";
import * as catalogSchema from "../core/catalog-backend/src/schema.ts";
import { createCatalogRouter } from "../core/catalog-backend/src/router.ts";
import { createCatalogCache } from "../core/catalog-backend/src/cache.ts";
import * as gitopsSchema from "../core/gitops-backend/src/schema.ts";
import { createGitOpsRouter } from "../core/gitops-backend/src/router.ts";

const drizzleOf = (plugin: string) => `${import.meta.dir}/../core/${plugin}-backend/drizzle`;
const USER = "test-admin";

/** Collaborators the reads under test never touch. */
const unused = <T>() => ({}) as T;
type Router = Record<string, unknown>;

const contracts = {
  incident: incidentContract,
  notification: notificationContract,
  catalog: catalogContract,
  gitops: gitopsContract,
} as const;

describe.skipIf(!isIntegrationEnabled())("confirm card names from real routers", () => {
  const routers: Record<string, Router> = {};
  const databases: Array<TestDb<Record<string, unknown>>> = [];
  const ids = { incident: "", update: "", link: "", systemLink: "", contact: "" };

  const rpcClient = stubRpcClient({
    forPlugin: ({ pluginId }: { pluginId: string }) =>
      new Proxy(
        {},
        {
          get: (_target, key: string) => (input: never) =>
            callRouter({
              procedure: routers[pluginId]![key] as never,
              input,
              as: adminPrincipal({ id: USER }),
            }),
        },
      ),
  });

  /** The card's names for one tool call, exactly as a dry run resolves them. */
  async function namesFor({
    pluginId,
    procedureKey,
    input,
  }: {
    pluginId: keyof typeof contracts;
    procedureKey: string;
    input: Record<string, unknown>;
  }) {
    const procedure = (contracts[pluginId] as Record<string, unknown>)[procedureKey];
    if (!isContractProcedure(procedure)) throw new Error(`no procedure ${procedureKey}`);
    const exposure = (procedure as unknown as { "~orpc": { meta: { ai: never } } })["~orpc"].meta.ai;
    const context = namingContextOf({
      procedure,
      pluginId,
      procedureKey,
      exposure,
      resourceTypes: new Set(),
    });
    const named = await namePreview({ input, current: undefined, context, rpcClient });
    return named.input as Record<string, unknown>;
  }

  beforeAll(async () => {
    const logger = createMockLogger();
    const cacheManager = createFakeCacheManager();

    const incidents = await withTestDb({
      schema: incidentSchema,
      migrationsFolder: drizzleOf("incident"),
    });
    databases.push(incidents);
    const service = new IncidentService(incidents.db, {
      tryAcquire: async () => null,
      withXactLock: async ({ fn }: { fn: () => Promise<unknown> }) => fn(),
    } as never);
    const incident = await service.createIncident({
      title: "Checkout errors",
      severity: "major",
      systemIds: ["sys-1"],
      suppressNotifications: false,
    } as never);
    ids.incident = incident.id;
    ids.update = (
      await service.addUpdate({ incidentId: incident.id, message: "Rolled back" } as never)
    ).id;
    ids.link = (
      await service.addLink({
        incidentId: incident.id,
        label: "Runbook",
        url: "https://runbook.test",
      } as never)
    ).id;
    routers["incident"] = createIncidentRouter({
      service,
      signalService: unused(),
      catalogClient: unused(),
      notificationClient: unused(),
      authClient: {
        listPrivateObjectIds: async () => [],
        getUserById: async () => null,
      } as never,
      logger,
      cache: createIncidentCache({ cacheManager, logger }),
    }) as unknown as Router;

    const notifications = await withTestDb({
      schema: notificationSchema,
      migrationsFolder: drizzleOf("notification"),
    });
    databases.push(notifications);
    // More than one page, the wanted one oldest.
    await notifications.db.insert(notificationSchema.notifications).values(
      Array.from({ length: 150 }, (_, index) => ({
        userId: USER,
        title: index === 0 ? "Disk almost full" : `Other ${index}`,
        body: "-",
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)),
      })),
    );
    routers["notification"] = createNotificationRouter({
      database: notifications.db,
      configService: unused(),
      signalService: unused(),
      strategyRegistry: { getStrategies: () => [] } as never,
      rpcApi: { forPlugin: () => ({}) } as never,
      logger,
      cache: createNotificationCache({ cacheManager, logger }),
      teamChannels: createTeamChannelService({
        database: notifications.db,
        logger,
        authClient: {
          isManagerOfTeam: async () => ({ isManager: true, isMember: true, teamExists: true }),
        },
      } as never),
    } as never) as unknown as Router;

    const catalog = await withTestDb({
      schema: catalogSchema,
      migrationsFolder: drizzleOf("catalog"),
    });
    databases.push(catalog);
    await catalog.db.insert(catalogSchema.systems).values({ id: "sys-1", name: "Checkout" });
    ids.systemLink = "link-1";
    await catalog.db
      .insert(catalogSchema.systemLinks)
      .values({ id: ids.systemLink, systemId: "sys-1", label: "Board", url: "https://board.test" });
    ids.contact = "contact-1";
    await catalog.db.insert(catalogSchema.systemContacts).values({
      id: ids.contact,
      systemId: "sys-1",
      type: "mailbox",
      email: "team@example.test",
      label: "On-call",
    });
    routers["catalog"] = createCatalogRouter({
      database: catalog.db,
      notificationClient: unused(),
      authClient: unused(),
      pluginId: "catalog",
      cache: createCatalogCache({ cacheManager, logger }),
      logger,
    } as never) as unknown as Router;

    const gitops = await withTestDb({
      schema: gitopsSchema,
      migrationsFolder: drizzleOf("gitops"),
    });
    databases.push(gitops);
    await gitops.db.insert(gitopsSchema.providers).values({
      id: "provider-1",
      type: "gitops-github.github" as never,
      target: "acme/infra",
      pathPattern: "*.yaml",
    } as never);
    await gitops.db.insert(gitopsSchema.provenance).values(
      Array.from({ length: 130 }, (_, index) => ({
        id: `prov-${index}`,
        apiVersion: "checkstack.dev/v1",
        namespace: "checkstack.dev",
        kind: "System",
        entityName: `system-${index}`,
        entityId: `entity-${index}`,
        providerId: "provider-1",
        repository: "acme/infra",
        filePath: `${index}.yaml`,
        status: "orphaned",
        lastSyncHash: "-",
      })) as never,
    );
    routers["gitops"] = createGitOpsRouter({
      database: gitops.db,
      queueManager: unused(),
      kindRegistry: { getKinds: () => [] } as never,
      providerTypes: { get: () => {}, list: () => [] } as never,
      secretResolver: unused(),
      logger,
    } as never) as unknown as Router;
  }, 120_000);

  afterAll(async () => {
    await Promise.all(databases.map((database) => database.dispose()));
  });

  it("names an incident's update and link", async () => {
    const incidentId = ids.incident;
    expect(
      await namesFor({
        pluginId: "incident",
        procedureKey: "editUpdate",
        input: { id: ids.update, incidentId },
      }),
    ).toMatchObject({ id: "Rolled back" });
    expect(
      await namesFor({
        pluginId: "incident",
        procedureKey: "removeLink",
        input: { id: ids.link, incidentId },
      }),
    ).toMatchObject({ id: "Runbook https://runbook.test" });
  });

  it("names a notification beyond the first page", async () => {
    const [first] = await databases[1]!.pool
      .query("SELECT id FROM notifications WHERE title = 'Disk almost full'")
      .then((result) => result.rows as Array<{ id: string }>);
    expect(
      await namesFor({
        pluginId: "notification",
        procedureKey: "deleteNotification",
        input: { id: first!.id },
      }),
    ).toEqual({ id: "Disk almost full" });
  });

  it("names a team channel by its id", async () => {
    const [channel] = await databases[1]!.db
      .insert(notificationSchema.notificationTeamChannels)
      .values({
        teamId: "t1",
        strategyQualifiedId: "test.hook",
        name: "#payments-alerts",
        address: {},
        createdBy: USER,
      } as never)
      .returning();
    expect(
      await namesFor({
        pluginId: "notification",
        procedureKey: "deleteTeamChannel",
        input: { id: channel!.id },
      }),
    ).toEqual({ id: "#payments-alerts" });
  });

  it("names a system's link and contact", async () => {
    expect(
      await namesFor({
        pluginId: "catalog",
        procedureKey: "removeSystemLink",
        input: { id: ids.systemLink, systemId: "sys-1" },
      }),
    ).toMatchObject({ id: "Board https://board.test" });
    expect(
      await namesFor({
        pluginId: "catalog",
        procedureKey: "removeSystemContact",
        input: { id: ids.contact, systemId: "sys-1" },
      }),
    ).toMatchObject({ id: "mailbox contact On-call team@example.test" });
  });

  it("names a GitOps provider and an orphaned entry beyond the first page", async () => {
    expect(
      await namesFor({
        pluginId: "gitops",
        procedureKey: "deleteProvider",
        input: { id: "provider-1" },
      }),
    ).toEqual({ id: "gitops-github.github acme/infra" });
    for (const index of [0, 129]) {
      expect(
        await namesFor({
          pluginId: "gitops",
          procedureKey: "dismissOrphan",
          input: { provenanceId: `prov-${index}` },
        }),
      ).toEqual({ provenanceId: `System system-${index}` });
    }
  });
});
