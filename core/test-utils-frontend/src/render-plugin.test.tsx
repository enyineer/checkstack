import "./setup";
import { describe, expect, it } from "bun:test";
import { fireEvent } from "@testing-library/react";
import { useEffect } from "react";
import {
  accessApiRef,
  createFrontendPlugin,
  extensionScope,
  usePluginClient,
  readyData,
  useApi,
  UserMenuItemsSlot,
  setMentionSearch,
  type PluginMention,
} from "@checkstack/frontend-api";
import { useConfirm } from "@checkstack/ui";
import {
  createClientDefinition,
  createRoutes,
  defineResource,
  IaNodes,
  proc,
  type PluginMetadata, testPluginMetadata } from "@checkstack/common";
import { z } from "zod";
import { createMockRpcApi } from "./mock-rpc-api";
import {
  adminPersona,
  guestPersona,
  mockApi,
  renderPlugin,
  teamPersona,
  userPersona,
} from "./index";

// ---- a small plugin under test -------------------------------------------

const pluginMetadata: PluginMetadata = testPluginMetadata({ pluginId: "widgets" });
const widgetResource = defineResource({
  plugin: pluginMetadata,
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: {
    read: { description: "View widgets" },
    manage: { description: "Edit widgets" },
  },
});

const WidgetSchema = z.object({ id: z.string(), name: z.string() });
const widgetContract = {
  listWidgets: proc({
    ai: { label: "Test tool", effect: "read", description: "List widgets." },
    userType: "authenticated",
    access: [widgetResource.rules.read],
    instanceAccess: { by: "type" },
  }).output(z.object({ widgets: z.array(WidgetSchema) })),
  deleteWidget: proc({
    ai: { label: "Test tool", effect: "destructive", description: "Delete a widget." },
    userType: "authenticated",
    access: [widgetResource.rules.manage],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: z.string() }))
    .output(z.object({ deleted: z.boolean() })),
};
const WidgetApi = createClientDefinition({ plugin: pluginMetadata, contract: widgetContract });

const widgetRoutes = createRoutes({
  plugin: { pluginId: "widgets" },
  mount: "/widgets",
  routes: {
    list: {
      path: "/",
      ia: {
        parent: IaNodes.settings,
        label: "Widgets",
        icon: "Box",
      },
    },
    detail: {
      path: "/:widgetId",
      ia: { parentRoute: "list", label: "Widget" },
    },
  },
});

function WidgetsPage() {
  const client = usePluginClient(WidgetApi);
  const access = useApi(accessApiRef);
  const confirm = useConfirm();
  const read = client.listWidgets.useGatedQuery({});
  const widgets = readyData(read)?.widgets ?? [];
  const rowAccess = access.useResourceAccess({
    accessRule: widgetResource.rules.manage,
    objectType: widgetResource.type,
    resourceIds: widgets.map((widget) => widget.id),
  });
  const remove = client.deleteWidget.useMutation();
  return (
    <ul>
      {widgets.map((widget) => (
        <li key={widget.id}>
          {widget.name}
          {rowAccess.canAccess(widget.id) && (
            <button
              type="button"
              onClick={async () => {
                if (await confirm.confirmDelete({ type: "widget", name: widget.name, loses: "Its data is deleted." })) {
                  remove.mutate({ id: widget.id });
                }
              }}
            >
              Delete {widget.name}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function WidgetMenuItem() {
  return <a href="/widgets">Widgets</a>;
}

const ext = extensionScope({ plugin: pluginMetadata });
const widgetsPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: widgetRoutes.routes.list,
      gate: { procedure: widgetContract.listWidgets },
      load: async () => ({ default: WidgetsPage }),
    },
  ],
  extensions: [
    ext.slot(UserMenuItemsSlot, {
      id: "user-menu.widgets",
      metadata: { order: 50 },
      component: WidgetMenuItem,
    }),
  ],
});

const widgets = [
  { id: "w1", name: "Alpha" },
  { id: "w2", name: "Beta" },
];
const listApi = mockApi(WidgetApi, {
  listWidgets: async () => ({ widgets }),
  deleteWidget: async () => ({ deleted: true }),
});

// ---- tests ---------------------------------------------------------------

describe("renderPlugin", () => {
  it("renders a route over the real query layer and records the calls", async () => {
    const view = await renderPlugin({
      plugin: widgetsPlugin,
      route: widgetRoutes.routes.list,
      apis: [listApi],
    });

    expect(await view.findByText("Alpha")).toBeTruthy();
    expect(view.accessDenied).toBe(false);
    expect(view.calls.map((call) => `${call.pluginId}.${call.procedure}`)).toContain(
      "widgets.listWidgets",
    );
  });

  it("shows the access-denied page to a persona the route gate refuses", async () => {
    const view = await renderPlugin({
      plugin: widgetsPlugin,
      route: widgetRoutes.routes.list,
      as: guestPersona(),
      apis: [listApi],
    });

    expect(view.accessDenied).toBe(true);
    expect(view.queryByText("Alpha")).toBeNull();
    expect(view.calls).toHaveLength(0);
  });

  it("answers per-row gates from the persona: rule holder, team grant, reader", async () => {
    const admin = await renderPlugin({
      plugin: widgetsPlugin,
      route: widgetRoutes.routes.list,
      as: adminPersona(),
      apis: [listApi],
    });
    await admin.findByText("Alpha");
    expect(admin.queryByText("Delete Alpha")).not.toBeNull();
    expect(admin.queryByText("Delete Beta")).not.toBeNull();
    admin.unmount();

    const team = await renderPlugin({
      plugin: widgetsPlugin,
      route: widgetRoutes.routes.list,
      as: teamPersona({
        rules: [widgetResource.rules.read.qualifiedId],
        manageableTypes: [widgetResource.type],
        accessibleIds: { [widgetResource.type]: ["w1"] },
      }),
      apis: [listApi],
    });
    await team.findByText("Alpha");
    expect(team.queryByText("Delete Alpha")).not.toBeNull();
    expect(team.queryByText("Delete Beta")).toBeNull();
    team.unmount();

    const reader = await renderPlugin({
      plugin: widgetsPlugin,
      route: widgetRoutes.routes.list,
      as: userPersona({ rules: [widgetResource.rules.read.qualifiedId] }),
      apis: [listApi],
    });
    await reader.findByText("Alpha");
    expect(reader.queryByText("Delete Alpha")).toBeNull();
  });

  it("runs a confirm dialog and a mutation end to end", async () => {
    const view = await renderPlugin({
      plugin: widgetsPlugin,
      route: widgetRoutes.routes.list,
      apis: [listApi],
    });
    fireEvent.click(await view.findByText("Delete Alpha"));
    fireEvent.click(await view.findByRole("button", { name: "Delete widget" }));

    await view.findByText("Alpha");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(view.calls.some((call) => call.procedure === "deleteWidget")).toBe(true);
    expect(
      view.calls.find((call) => call.procedure === "deleteWidget")?.input,
    ).toEqual({ id: "w1" });
  });

  it("fails a call the test did not mock, naming the procedure", async () => {
    const view = await renderPlugin({
      plugin: widgetsPlugin,
      route: widgetRoutes.routes.list,
      apis: [mockApi(WidgetApi, {})],
    });
    // The query rejects with the message; the page simply shows no rows.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(view.queryByText("Alpha")).toBeNull();
    expect(view.calls.map((call) => call.procedure)).toEqual(["listWidgets"]);
    const rpc = createMockRpcApi({ apis: [mockApi(WidgetApi, {})], calls: [] });
    await expect(rpc.forPlugin(WidgetApi).listWidgets({})).rejects.toThrow(
      "did not mock widgets.listWidgets",
    );
  });

  it("mounts an extension of the plugin by its full id", async () => {
    const view = await renderPlugin({
      plugin: widgetsPlugin,
      extension: "widgets.user-menu.widgets",
    });
    expect(view.queryByText("Widgets")).not.toBeNull();
  });

  it("answers the mention picker from the plugin's own registrar", async () => {
    const mention: PluginMention = {
      type: "widget",
      label: "Widgets",
      toRoute: ({ id }) => `/widgets/${id}`,
    };
    const Registrar = () => {
      useEffect(() => {
        setMentionSearch({
          mention,
          search: async ({ query }) =>
            [{ id: "w1", label: "Lobby" }].filter(({ label }) =>
              label.toLowerCase().includes(query),
            ),
        });
      }, []);
      return <></>;
    };
    const view = await renderPlugin({
      plugin: { ...widgetsPlugin, mentions: [mention] },
      ui: <Registrar />,
    });
    expect(await view.searchMentions({ query: "lob" })).toMatchObject([
      { type: "widget", label: "Lobby", displayName: "Widgets" },
    ]);
    expect(await view.searchMentions({ query: "zzz" })).toEqual([]);
  });

  it("mounts any element under the same providers", async () => {
    function Probe() {
      const confirm = useConfirm();
      return <button onClick={() => void confirm.confirmDiscard()}>ask</button>;
    }
    const view = await renderPlugin({ ui: <Probe /> });
    fireEvent.click(view.getByText("ask"));
    expect(await view.findByText("Discard changes?")).toBeTruthy();
  });

  it("rejects an ambiguous or incomplete mount", async () => {
    await expect(renderPlugin({})).rejects.toThrow(/exactly one of/);
    await expect(
      renderPlugin({ route: widgetRoutes.routes.list }),
    ).rejects.toThrow(/needs `plugin`/);
    await expect(
      renderPlugin({ plugin: widgetsPlugin, route: widgetRoutes.routes.detail }),
    ).rejects.toThrow(/declares no route widgets.detail/);
    await expect(
      renderPlugin({ plugin: widgetsPlugin, extension: "widgets.nope" }),
    ).rejects.toThrow(/contributes no extension/);
  });
});

