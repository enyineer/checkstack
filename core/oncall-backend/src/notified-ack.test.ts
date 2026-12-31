/**
 * Behavioral authorization of `acknowledgeNotifiedPage`: a person a page was
 * sent to may acknowledge THAT page without the operate rule; nobody else may
 * through this door, and it grants nothing beyond the one page.
 */
import { describe, expect, test } from "bun:test";
import {
  callRouter,
  callRouterError,
  servicePrincipal,
  teamPrincipal,
  userPrincipal,
} from "@checkstack/test-utils-backend";
import { canAcknowledgeNotified } from "./page-access";
import { createOncallRouter } from "./router";

describe("canAcknowledgeNotified", () => {
  test("only a user the page was sent to", () => {
    expect(
      canAcknowledgeNotified({ principalType: "user", notifiedToCaller: true }),
    ).toBe("allowed");
    expect(
      canAcknowledgeNotified({
        principalType: "user",
        notifiedToCaller: false,
      }),
    ).toBe("forbidden");
    expect(
      canAcknowledgeNotified({
        principalType: "service",
        notifiedToCaller: true,
      }),
    ).toBe("forbidden");
    expect(
      canAcknowledgeNotified({
        principalType: "application",
        notifiedToCaller: true,
      }),
    ).toBe("forbidden");
    expect(
      canAcknowledgeNotified({
        principalType: undefined,
        notifiedToCaller: true,
      }),
    ).toBe("forbidden");
  });
});

function build() {
  const acknowledged: Array<{ pageId: string; userId: string; via: string }> =
    [];
  const resolved: string[] = [];
  const router = createOncallRouter({
    installedProblemKinds: async () => [],
    pageLinkReader: () => ({}) as never,
    service: {} as never,
    resolver: {} as never,
    directory: {} as never,
    providers: {} as never,
    providerHandlers: {} as never,
    pagingSyncHandlers: {} as never,
    paging: {
      acknowledge: async (args: {
        pageId: string;
        userId: string;
        via: string;
      }) => {
        acknowledged.push(args);
        return "done";
      },
      resolve: async ({ pageId }: { pageId: string }) => {
        resolved.push(pageId);
        return "done";
      },
    } as never,
    pageStore: {
      getPage: async ({ id }: { id: string }) =>
        id === "p1" ? { id: "p1", systemId: "s1" } : undefined,
      pageIdsNotifiedTo: async ({
        userId,
        pageIds,
      }: {
        userId: string;
        pageIds: string[];
      }) =>
        new Set(userId === "paged" ? pageIds.filter((id) => id === "p1") : []),
    } as never,
    pageViews: {} as never,
    systemAccess: { accessibleSystemIds: async () => [] },
    secretNames: async () => [],
    usersWithOperate: async ({ userIds }: { userIds: string[] }) => userIds,
    usersWithTeamOperate: async () => [],
    usersWithoutAlertChannel: async () => [],
    teamAccess: {
      managesAnyTeam: async () => false,
      membership: async () => ({
        isManager: false,
        isMember: false,
        teamExists: true,
      }),
    },
  });
  return { router, acknowledged, resolved };
}

const input = { pageId: "p1", via: "notification" as const };

describe("acknowledgeNotifiedPage", () => {
  test("a person paged on the page acknowledges it with no rule at all", async () => {
    const { router, acknowledged } = build();
    const out = await callRouter({
      procedure: router.acknowledgeNotifiedPage,
      input,
      as: userPrincipal({ id: "paged", rules: [] }),
    });
    expect(out).toEqual({ status: "acknowledged" });
    expect(acknowledged).toEqual([
      { pageId: "p1", userId: "paged", via: "notification" },
    ]);
  });

  test("a team-grant holder who was paged may too", async () => {
    const { router, acknowledged } = build();
    await callRouter({
      procedure: router.acknowledgeNotifiedPage,
      input,
      as: teamPrincipal({ id: "paged", rules: [] }),
    });
    expect(acknowledged).toHaveLength(1);
  });

  test("someone who was not paged is refused, even with every rule", async () => {
    const { router, acknowledged } = build();
    const error = await callRouterError({
      procedure: router.acknowledgeNotifiedPage,
      input,
      as: userPrincipal({ id: "other", rules: ["*"] }),
    });
    expect(error).toMatchObject({ code: "FORBIDDEN" });
    expect(acknowledged).toEqual([]);
  });

  test("a service is refused (only people acknowledge)", async () => {
    const { router, acknowledged } = build();
    const error = await callRouterError({
      procedure: router.acknowledgeNotifiedPage,
      input,
      as: servicePrincipal(),
    });
    expect(error).toMatchObject({ code: "FORBIDDEN" });
    expect(acknowledged).toEqual([]);
  });

  test("an unknown page looks the same as a page nobody paged you on", async () => {
    const { router } = build();
    const error = await callRouterError({
      procedure: router.acknowledgeNotifiedPage,
      input: { pageId: "missing", via: "ui" },
      as: userPrincipal({ id: "paged", rules: [] }),
    });
    expect(error).toMatchObject({ code: "FORBIDDEN" });
  });

  test("being paged grants no resolve: resolvePage still needs the operate rule", async () => {
    const { router, resolved } = build();
    const error = await callRouterError({
      procedure: router.resolvePage,
      input: { systemId: "s1", pageId: "p1" },
      as: userPrincipal({ id: "paged", rules: [] }),
    });
    expect(error).toMatchObject({ code: "FORBIDDEN" });
    expect(resolved).toEqual([]);
  });
});
