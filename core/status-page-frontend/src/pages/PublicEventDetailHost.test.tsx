import { testPluginMetadata } from "@checkstack/common";
import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  guestPersona,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { createFrontendPlugin, extensionScope } from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import {
  PublicEventDetailSlot,
  StatusPageApi,
  statusPageAccess,
  type PublicEventDetailContext,
} from "@checkstack/status-page-common";
import { RendererRemotesProvider } from "../remote-renderers";
import { PublicEventDetailHost } from "./PublicEventDetailHost";

afterEach(() => {
  cleanup();
  hostPluginRegistry.reset();
});

const anonymous = () =>
  guestPersona({ rules: [statusPageAccess.published.qualifiedId] });

const CONTEXT: PublicEventDetailContext = {
  slug: "acme",
  id: "x1",
  backHref: "/",
  buildDetailHref: () => undefined,
};

const PAGE = {
  slug: "acme",
  title: "Acme",
  theme: { mode: "auto" as const },
  blocks: [],
  overallStatus: { status: "operational" as const, label: "All systems operational" },
  emailConfirmationRequired: true,
  emailSubscriptionsEnabled: false,
  subscribableSystems: [],
  subscriptionCategories: [],
  generatedAt: "2026-07-01T00:00:00Z",
  rendererRemotes: [
    { widgetTypeId: "statuspage.deploys", packageName: "@acme/deploys-frontend" },
  ],
};

/** A plugin as its lean public remote would register it. */
const deploysPlugin = () =>
  createFrontendPlugin({
    metadata: testPluginMetadata({ pluginId: "acme-deploys" }),
    extensions: [
      extensionScope({ plugin: { pluginId: "acme-deploys" } }).slot(PublicEventDetailSlot, {
        id: "public-detail.deploy",
        component: ({ id }: PublicEventDetailContext) => <p>Deploy {id}</p>,
        metadata: { kind: "deploy" },
      }),
    ],
  });

describe("PublicEventDetailHost", () => {
  it("loads the page's renderer remotes, then draws the page the owner contributed", async () => {
    const loaded: string[] = [];
    const view = await renderPlugin({
      ui: (
        <RendererRemotesProvider
          value={async (remotes) => {
            loaded.push(...remotes.map((r) => r.packageName));
            hostPluginRegistry.register(deploysPlugin());
          }}
        >
          <PublicEventDetailHost {...CONTEXT} kind="deploy" />
        </RendererRemotesProvider>
      ),
      as: anonymous(),
      apis: [mockApi(StatusPageApi, { getPublishedStatusPage: async () => PAGE })],
    });
    expect(await view.findByText("Deploy x1")).toBeTruthy();
    expect(loaded).toEqual(["@acme/deploys-frontend"]);
    // Never "not found" while the remote was still loading.
    expect(view.queryByText("Not found")).toBeNull();
  });

  it("is a neutral not-found for a kind no plugin contributed, after the remotes loaded", async () => {
    const view = await renderPlugin({
      ui: (
        <RendererRemotesProvider value={async () => {}}>
          <PublicEventDetailHost {...CONTEXT} kind="nothing-owns-this" />
        </RendererRemotesProvider>
      ),
      as: anonymous(),
      apis: [mockApi(StatusPageApi, { getPublishedStatusPage: async () => PAGE })],
    });
    expect(await view.findByText("Not found")).toBeTruthy();
  });

  it("says that the page is not available, which is not 'not found', when it cannot be read", async () => {
    const view = await renderPlugin({
      ui: <PublicEventDetailHost {...CONTEXT} kind="deploy" />,
      as: anonymous(),
      apis: [
        mockApi(StatusPageApi, {
          getPublishedStatusPage: async () => {
            throw new Error("down");
          },
        }),
      ],
    });
    expect(await view.findByText("This status page is not available right now.")).toBeTruthy();
    expect(view.queryByText("Not found")).toBeNull();
    expect(view.container.textContent).not.toContain("down");
  });
});
