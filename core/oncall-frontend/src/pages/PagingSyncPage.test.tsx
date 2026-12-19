import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  provideApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { authApiRef, defaultAuthApi } from "@checkstack/auth-frontend/api";
import {
  oncallAccess,
  oncallRoutes,
  type PagingSyncProviderInfo,
  type PagingSyncTarget,
} from "@checkstack/oncall-common";
import { OncallApi } from "../api";
import oncallPlugin from "../index";

afterEach(() => cleanup());

const session = provideApi(authApiRef, {
  ...defaultAuthApi,
  useSession: () => ({ isPending: false, data: undefined }),
});
const admin = () =>
  userPersona({ rules: [oncallAccess.policy.manage.qualifiedId] });

const pagerduty: PagingSyncProviderInfo = {
  id: "oncall-pagerduty.pagerduty",
  label: "PagerDuty",
  description: "Open incidents in PagerDuty.",
  capabilities: { inbound: true, services: true },
};
const target: PagingSyncTarget = {
  id: "t1",
  name: "Prod pager",
  providerId: pagerduty.id,
  connectionId: "c1",
  externalServiceId: "P123",
  enabled: true,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

describe("paging sync page", () => {
  it("lists the targets with their provider and service", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.pagingSync,
      as: admin(),
      apis: [
        mockApi(OncallApi, {
          listPagingSyncTargets: async () => [target],
          listPagingSyncProviders: async () => [pagerduty],
        }),
      ],
      overrides: [session],
    });
    expect((await view.findAllByText("Prod pager")).length).toBeGreaterThan(0);
    expect(view.container.textContent).toContain("PagerDuty, service P123");
    expect(
      view.getAllByRole("checkbox", { name: "Mirror pages to Prod pager" }),
    ).toHaveLength(1);
  });

  it("an empty list explains what a target is, a failed read is an error and not 'no targets'", async () => {
    const empty = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.pagingSync,
      as: admin(),
      apis: [
        mockApi(OncallApi, {
          listPagingSyncTargets: async () => [],
          listPagingSyncProviders: async () => [pagerduty],
        }),
      ],
      overrides: [session],
    });
    expect(await empty.findByText("No paging-sync targets yet")).toBeTruthy();
    cleanup();

    const failed = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.pagingSync,
      as: admin(),
      apis: [
        mockApi(OncallApi, {
          listPagingSyncTargets: async () => {
            throw new Error("backend down");
          },
          listPagingSyncProviders: async () => [pagerduty],
        }),
      ],
      overrides: [session],
    });
    await failed.findByRole("alert");
    expect(failed.queryByText("No paging-sync targets yet")).toBeNull();
  });
});
