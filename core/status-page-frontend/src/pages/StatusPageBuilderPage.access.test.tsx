import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import {
  StatusPageApi,
  statusPageAccess,
  statusPageRoutes,
  type StatusPage,
} from "@checkstack/status-page-common";
import statusPagePlugin from "../index";

afterEach(() => cleanup());

const MANAGE_PAGE = statusPageAccess.page.manage.qualifiedId;
const PUBLICATION = statusPageAccess.publication.qualifiedId;

const page: StatusPage = {
  id: "p1",
  title: "Acme status",
  slug: "acme",
  visibility: "public",
  theme: { mode: "auto" },
  draftLayout: [],
  publishedLayout: null,
  published: false,
  publishedAt: null,
  customDomain: null,
  publishedEnvironmentIds: [],
  emailSubscriptionsEnabled: false,
  emailSubscribersHourlyQuota: 60,
  emailVerificationRequired: true,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
};

const failing = async (): Promise<never> => {
  throw new Error("backend down");
};

const renderBuilder = ({
  rules,
  getStatusPage = async () => page,
}: {
  rules: string[];
  getStatusPage?: () => Promise<StatusPage>;
}) =>
  renderPlugin({
    plugin: statusPagePlugin,
    route: statusPageRoutes.routes.builder,
    routeParams: { id: "p1" },
    as: userPersona({ rules }),
    apis: [
      mockApi(StatusPageApi, {
        getStatusPage,
        previewStatusPage: async () => ({
          blocks: [],
          generatedAt: "2026-12-01T00:00:00Z",
        }),
        listWidgetTypes: async () => ({ widgetTypes: [] }),
      }),
    ],
  });

describe("StatusPageBuilderPage: publish controls need the publication rule", () => {
  it("lets a page editor save a draft but not publish", async () => {
    const view = await renderBuilder({ rules: [MANAGE_PAGE] });
    expect(
      (await view.findAllByRole("button", { name: /save changes/i })).length,
    ).toBeGreaterThan(0);
    expect(view.queryAllByRole("button", { name: /^publish/i })).toHaveLength(0);
  });

  it("shows Publish to the holder of the publication rule", async () => {
    const view = await renderBuilder({ rules: [MANAGE_PAGE, PUBLICATION] });
    expect(
      (await view.findAllByRole("button", { name: /^publish/i })).length,
    ).toBeGreaterThan(0);
  });
});

describe("StatusPageBuilderPage: a failed read is not a missing page", () => {
  it("shows the error with a retry, never 'no longer exists'", async () => {
    const view = await renderBuilder({
      rules: [MANAGE_PAGE],
      getStatusPage: failing,
    });
    expect(await view.findByRole("button", { name: /try again/i })).toBeTruthy();
    expect(view.queryByText(/no longer exists/)).toBeNull();
  });
});
