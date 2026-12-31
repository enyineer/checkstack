import { ORPCError } from "@orpc/server";
import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import {
  createInheritanceWorld,
  PRIVATE_MARKER,
  teamRole,
} from "@checkstack/test-utils-backend";
import { filterIdsByReadScope, type ReadScope } from "@checkstack/common";
import { statusPageResourceTypes } from "@checkstack/status-page-common";
import { createStatusPageRouter } from "./router";
import type { StatusPageService } from "./service";


/** Applies a read scope to canned rows by id, as the service's query would. */
function inScope<T extends { id: string }>({
  scope,
  items,
}: {
  scope?: ReadScope;
  items: T[];
}): T[] {
  if (!scope) return items;
  const readable = new Set(
    filterIdsByReadScope({ scope, ids: items.map((item) => item.id) }),
  );
  return items.filter((item) => readable.has(item.id));
}

/**
 * Team access inheritance for status pages, end to end through the REAL router
 * and the platform `autoAuthMiddleware`, over the shared decision engine.
 *
 * Edge under test: statuspage.page -> catalog.system, `configuration`. The links
 * are derived from the widget configs (the systems a page shows). Reading needs
 * a role on ANY shown system; editing needs the Editor role on EVERY shown
 * system; a page that shows only private systems is hidden from global readers.
 */

const PLUGIN = "statuspage";
const READ = "statuspage.page.read";
const MANAGE = "statuspage.page.manage";

function page(id: string) {
  return {
    id,
    title: `Page ${id}`,
    slug: id,
    visibility: "authenticated" as const,
    theme: {} as never,
    draftLayout: [],
    publishedLayout: null,
    published: false,
    publishedAt: null,
    customDomain: null,
    emailSubscriptionsEnabled: false,
    emailSubscribersHourlyQuota: null,
    emailVerificationRequired: true,
    publishedEnvironmentIds: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function summary(id: string) {
  const { id: pageId, slug, title, visibility, published, publishedAt, updatedAt } =
    page(id);
  return {
    id: pageId,
    slug,
    title,
    visibility,
    published,
    publishedAt,
    customDomain: null,
    updatedAt,
  };
}

function scenario() {
  const world = createInheritanceWorld({
    childType: statusPageResourceTypes.page,
    kind: "configuration",
  });
  world.setTeams({ userId: "ed1", teamIds: ["team-1"] }); // Editor on S1 only
  world.setTeams({ userId: "both", teamIds: ["team-1", "team-2"] }); // Editor on S1 + S2
  world.setTeams({ userId: "view", teamIds: ["team-v"] }); // Viewer on S1
  world.setTeams({ userId: "gina", teamIds: [] }); // global reader
  world.setSystemTuples({
    systemId: "S1",
    tuples: [
      teamRole({ teamId: "team-1", role: "editor" }),
      teamRole({ teamId: "team-v", role: "viewer" }),
    ],
  });
  world.setSystemTuples({
    systemId: "S2",
    tuples: [teamRole({ teamId: "team-2", role: "editor" })],
  });
  world.setSystemTuples({ systemId: "S3", tuples: [PRIVATE_MARKER] });
  world.setLinks({ childId: "p12", systemIds: ["S1", "S2"] });
  world.setLinks({ childId: "p3", systemIds: ["S3"] });

  const update = mock(async (input: { id: string }) => page(input.id));
  const service = {
    get: async (id: string) => page(id),
    list: async ({ scope }: { scope?: ReadScope } = {}) =>
      inScope({ scope, items: [summary("p12"), summary("p3")] }),
    update,
    collectBoundResources: () => [],
  } as unknown as StatusPageService;
  const router = createStatusPageRouter({
    service,
    subscriberService: {} as never,
    internalUrl: "http://localhost",
  });
  return { world, router, update };
}

describe("status page inherits team access from the systems it shows", () => {
  it("a Viewer on a shown system reads the page but cannot edit it", async () => {
    const { world, router, update } = scenario();
    const context = world.caller({ userId: "view", pluginId: PLUGIN });
    await expect(
      call(router.getStatusPage, { id: "p12" }, { context }),
    ).resolves.toMatchObject({ id: "p12" });
    await expect(
      call(router.updateStatusPage, { id: "p12", title: "x" } as never, {
        context,
      }),
    ).rejects.toThrow();
    expect(update).not.toHaveBeenCalled();
  });

  it("an Editor on S1 only cannot edit a page showing S1 and S2", async () => {
    const { world, router, update } = scenario();
    const context = world.caller({ userId: "ed1", pluginId: PLUGIN });
    await expect(
      call(router.updateStatusPage, { id: "p12", title: "x" } as never, {
        context,
      }),
    ).rejects.toThrow();
    expect(update).not.toHaveBeenCalled();
  });

  it("Editors on both systems can edit it", async () => {
    const { world, router, update } = scenario();
    const context = world.caller({ userId: "both", pluginId: PLUGIN });
    await call(router.updateStatusPage, { id: "p12", title: "x" } as never, {
      context,
    });
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("a global reader without a team role cannot see a page of a private system", async () => {
    const { world, router } = scenario();
    const context = world.caller({
      userId: "gina",
      rules: [READ],
      pluginId: PLUGIN,
    });
    await expect(
      call(router.getStatusPage, { id: "p3" }, { context }),
    ).rejects.toThrow();
    await expect(
      call(router.getStatusPage, { id: "p12" }, { context }),
    ).resolves.toMatchObject({ id: "p12" });
  });

  it("the page list is filtered to what the caller may read", async () => {
    const { world, router } = scenario();
    const reader = world.caller({
      userId: "gina",
      rules: [READ],
      pluginId: PLUGIN,
    });
    const global = await call(router.listStatusPages, {} as never, {
      context: reader,
    });
    expect(global.pages.map((p) => p.id)).toEqual(["p12"]);
  });

  it("rejects a layout whose block configs do not fit their widgets, with every issue", async () => {
    const { world } = scenario();
    const update = mock(async (input: { id: string }) => page(input.id));
    const service = {
      get: async (id: string) => page(id),
      update,
      validateLayout: () => [
        { path: [0, "config", "systemId"], message: "Pick a system" },
        { path: [1, "type"], message: "Unknown widget type" },
      ],
      collectBoundResources: () => [],
    } as unknown as StatusPageService;
    const gated = createStatusPageRouter({
      service,
      subscriberService: {} as never,
      internalUrl: "http://localhost",
    });
    const admin = world.caller({ userId: "adm", rules: [MANAGE, READ], pluginId: PLUGIN });
    const error = await call(
      gated.updateStatusPage,
      { id: "p12", draftLayout: [{ id: "b1", type: "x" }, { id: "b2", type: "y" }] } as never,
      { context: admin },
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ORPCError);
    expect((error as ORPCError<string, unknown>).code).toBe("BAD_REQUEST");
    expect((error as ORPCError<string, unknown>).data).toEqual({
      code: "CONFIG_VALIDATION",
      issues: [
        { path: ["draftLayout", 0, "config", "systemId"], message: "Pick a system" },
        { path: ["draftLayout", 1, "type"], message: "Unknown widget type" },
      ],
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("a page editor may not ADD a system they cannot manage to the layout", async () => {
    const { world, router } = scenario();
    const service = {
      get: async (id: string) => page(id),
      update: mock(async (input: { id: string }) => page(input.id)),
      validateLayout: () => [],
      assertAddedBindingsReadable: async () => {},
      collectBoundResources: (layout: Array<{ config: { system?: string } }>) =>
        layout.map((b) => ({
          resourceType: "catalog.system",
          resourceId: b.config.system ?? "",
        })),
    } as unknown as StatusPageService;
    const gated = createStatusPageRouter({
      service,
      subscriberService: {} as never,
      internalUrl: "http://localhost",
    });
    // "both" edits p12 (Editor on S1 and S2) but holds no role on S4.
    const context = world.caller({ userId: "both", pluginId: PLUGIN });
    await expect(
      call(
        gated.updateStatusPage,
        { id: "p12", draftLayout: [{ id: "b1", type: "x", config: { system: "S4" } }] } as never,
        { context },
      ),
    ).rejects.toThrow(/Editor role on every system/);
    // A global page manager is not restricted.
    const admin = world.caller({
      userId: "adm",
      rules: [MANAGE, READ],
      pluginId: PLUGIN,
    });
    await call(
      gated.updateStatusPage,
      { id: "p12", draftLayout: [{ id: "b1", type: "x", config: { system: "S4" } }] } as never,
      { context: admin },
    );
  });

  describe("a published page is widened only by somebody who may publish", () => {
    const PUBLISH = "statuspage.publication.manage";
    const widening = [
      { visibility: "public" },
      { publishedEnvironmentIds: [] },
      { emailSubscriptionsEnabled: true },
      { emailVerificationRequired: false },
    ];
    const publishedScenario = () => {
      const { world } = scenario();
      const update = mock(async (input: { id: string }) => page(input.id));
      const router = createStatusPageRouter({
        service: {
          get: async (id: string) => ({
            ...page(id),
            published: true,
            publishedEnvironmentIds: ["prod"],
          }),
          update,
        } as unknown as StatusPageService,
        subscriberService: {} as never,
        internalUrl: "http://localhost",
      });
      return { world, router, update };
    };

    it("refuses a team editor and somebody who manages all pages", async () => {
      const { world, router, update } = publishedScenario();
      for (const context of [
        world.caller({ userId: "both", pluginId: PLUGIN }),
        world.caller({ userId: "adm", rules: [MANAGE, READ], pluginId: PLUGIN }),
      ]) {
        for (const change of widening) {
          await expect(
            call(router.updateStatusPage, { id: "p12", ...change } as never, { context }),
          ).rejects.toThrow(/may publish status pages/);
        }
        // Everything else stays theirs.
        await call(
          router.updateStatusPage,
          { id: "p12", title: "New", visibility: "authenticated" } as never,
          { context },
        );
      }
      expect(update).toHaveBeenCalledTimes(2);
    });

    it("lets a publisher do it", async () => {
      const { world, router, update } = publishedScenario();
      const context = world.caller({
        userId: "pub",
        rules: [MANAGE, READ, PUBLISH],
        pluginId: PLUGIN,
      });
      for (const change of widening) {
        await call(router.updateStatusPage, { id: "p12", ...change } as never, { context });
      }
      expect(update).toHaveBeenCalledTimes(4);
    });
  });
});
