import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  fireEvent,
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
  unpublishStatusPage,
}: {
  rules: string[];
  getStatusPage?: () => Promise<StatusPage>;
  unpublishStatusPage?: () => Promise<StatusPage>;
}) =>
  renderPlugin({
    plugin: statusPagePlugin,
    route: statusPageRoutes.routes.builder,
    routeParams: { id: "p1" },
    as: userPersona({ rules }),
    apis: [
      mockApi(StatusPageApi, {
        getStatusPage,
        ...(unpublishStatusPage ? { unpublishStatusPage } : {}),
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
      // Nothing edited yet, so the button has nothing to save.
      (await view.findAllByRole("button", { name: "No changes" })).length,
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

describe("StatusPageBuilderPage: an internal page that is published", () => {
  const internal = async (): Promise<StatusPage> => ({
    ...page,
    published: true,
    visibility: "authenticated",
  });

  it("is made public only by somebody who may publish", async () => {
    const editor = await renderBuilder({ rules: [MANAGE_PAGE], getStatusPage: internal });
    const locked = await editor.findByRole("combobox", { name: "Visibility" });
    expect(locked.hasAttribute("disabled")).toBe(true);
    expect(editor.getByText(/Only somebody who may publish status pages/)).toBeTruthy();
    editor.unmount();
    const publisher = await renderBuilder({
      rules: [MANAGE_PAGE, PUBLICATION],
      getStatusPage: internal,
    });
    const open = await publisher.findByRole("combobox", { name: "Visibility" });
    expect(open.hasAttribute("disabled")).toBe(false);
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

describe("StatusPageBuilderPage: what visitors see", () => {
  const live: StatusPage = {
    ...page,
    published: true,
    publishedAt: "2026-12-02T00:00:00Z",
    draftLayout: [{ id: "b1", type: "text", config: { body: "Hello" } }],
    publishedLayout: [{ id: "b1", type: "text", config: { body: "Hello" } }],
  };
  const rules = [MANAGE_PAGE, PUBLICATION];

  it("has nothing to publish while the blocks are the published ones", async () => {
    const view = await renderBuilder({ rules, getStatusPage: async () => live });
    const publish = await view.findByRole("button", { name: "Publish changes" });
    expect(publish.hasAttribute("disabled")).toBe(true);
    expect(view.getByText("Published")).toBeTruthy();
  });

  it("offers to publish a saved draft that visitors do not see yet", async () => {
    const view = await renderBuilder({
      rules,
      getStatusPage: async () => ({ ...live, publishedLayout: [] }),
    });
    const publish = await view.findByRole("button", { name: "Publish changes" });
    expect(publish.hasAttribute("disabled")).toBe(false);
    expect(view.getByText("Changes not published")).toBeTruthy();
  });

  it("asks before it takes a page offline", async () => {
    const view = await renderBuilder({
      rules,
      getStatusPage: async () => live,
      unpublishStatusPage: async () => page,
    });
    const taken = () => view.calls.filter((call) => call.procedure === "unpublishStatusPage");
    fireEvent.click(await view.findByRole("button", { name: "More actions" }));
    fireEvent.click(await view.findByRole("menuitem", { name: "Take offline" }));
    expect(await view.findByText("Take Acme status offline?")).toBeTruthy();
    expect(
      view.getByText("Visitors will see a not found page until you publish it again."),
    ).toBeTruthy();
    expect(taken()).toHaveLength(0);
    fireEvent.click(view.getByRole("button", { name: "Take offline" }));
    await view.findByText("Published");
    expect(taken()).toHaveLength(1);
  });
});
