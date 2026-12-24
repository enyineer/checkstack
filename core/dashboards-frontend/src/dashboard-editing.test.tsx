import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { Link, useLocation } from "react-router";
import { cleanup, mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  DASHBOARD_WIDGET_PANEL_TYPE,
  DashboardsApi,
  type Dashboard,
} from "@checkstack/dashboards-common";
import { CreateDashboardDialog } from "./components/CreateDashboardDialog";
import { DashboardView } from "./components/DashboardView";
import { QueryRow } from "./components/PanelEditor";
import { WidgetPickerDialog } from "./components/WidgetPickerDialog";
import { DashboardsListPage } from "./pages/DashboardsListPage";

afterEach(() => cleanup());

const dashboard: Dashboard = {
  id: "d1",
  systemId: null,
  title: "Shop",
  description: null,
  tags: [],
  visibility: "authenticated",
  visibleRoleIds: [],
  panels: [
    {
      id: "p1",
      type: DASHBOARD_WIDGET_PANEL_TYPE,
      title: "Health",
      gridPos: { x: 0, y: 0, w: 12, h: 4 },
      queries: [],
      options: { widgetId: "gone" },
    },
  ],
  settings: { timeRange: { from: "now-6h", to: "now" }, refreshSeconds: 0 },
  createdBy: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

const catalog = () => mockApi(CatalogApi, { listSystems: async () => ({ systems: [] }) });

const Path = () => <output>{useLocation().pathname}</output>;

const openEditor = ({
  onSave = async () => {},
  deleting = false,
}: { onSave?: () => Promise<void>; deleting?: boolean } = {}) =>
  renderPlugin({
    ui: (
      <>
        <Link to="/elsewhere">Leave</Link>
        <Path />
        <DashboardView
          dashboard={dashboard}
          variant="page"
          canEdit
          saving={false}
          onSave={onSave}
          deleting={deleting}
        />
      </>
    ),
    search: "edit=1",
    apis: [catalog()],
  });

type View = Awaited<ReturnType<typeof openEditor>>;

async function removePanel(view: View) {
  fireEvent.click(await view.findByRole("button", { name: "Panel menu" }));
  fireEvent.click(await view.findByRole("menuitem", { name: "Remove" }));
  await view.findByRole("button", { name: "Discard changes" });
}

describe("leaving a dashboard with unsaved changes (late/5)", () => {
  it("asks before going to another page of the app", async () => {
    const view = await openEditor();
    await removePanel(view);
    fireEvent.click(view.getByText("Leave"));
    expect(await view.findByText("Discard changes?")).toBeTruthy();
    expect(view.queryByText("/elsewhere")).toBeNull();
  });

  it("does not ask without changes, nor while the dashboard is deleted", async () => {
    const clean = await openEditor();
    await clean.findByRole("button", { name: "Cancel" });
    fireEvent.click(clean.getByText("Leave"));
    expect(await clean.findByText("/elsewhere")).toBeTruthy();
    cleanup();

    const deleted = await openEditor({ deleting: true });
    await removePanel(deleted);
    fireEvent.click(deleted.getByText("Leave"));
    expect(await deleted.findByText("/elsewhere")).toBeTruthy();
  });

  it("keeps the draft when the save fails", async () => {
    let saves = 0;
    const view = await openEditor({
      onSave: async () => {
        saves += 1;
        throw new Error("down");
      },
    });
    await removePanel(view);
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(saves).toBe(1));
    expect(view.getByRole("button", { name: "Discard changes" })).toBeTruthy();
    expect(view.getByText("This dashboard is empty")).toBeTruthy();
  });
});

describe("texts of the editor", () => {
  it("shows the word Add on every screen size", async () => {
    const view = await openEditor();
    const add = await view.findByRole("button", { name: "Add" });
    expect(add.querySelector(".hidden")).toBeNull();
    expect(add.className).not.toContain("sr-only");
  });

  it("says what a ready-made panel is good for", async () => {
    const view = await renderPlugin({
      ui: (
        <WidgetPickerDialog
          open
          onOpenChange={() => {}}
          widgets={new Map()}
          placedWidgetIds={[]}
          onPick={() => {}}
        />
      ),
    });
    expect(await view.findByText("Add a ready-made panel")).toBeTruthy();
    expect(view.getByText(/There is no query to set up/)).toBeTruthy();
    expect(view.queryByText(/widget|load their own data/i)).toBeNull();
  });
});

describe("one query (DEF-68)", () => {
  const row = (only: boolean, hidden = false) =>
    renderPlugin({
      ui: (
        <QueryRow
          only={only}
          query={{ refId: "A", dataSourceId: "x", query: {}, hidden }}
          systemId={null}
          systems={[]}
          dataSources={new Map()}
          onChange={() => {}}
        />
      ),
    });

  it("has no letter and nothing to hide, and does not ask for the system again", async () => {
    const view = await row(true);
    expect(view.queryByText("A")).toBeNull();
    expect(view.queryByText("Hide")).toBeNull();
    expect(view.queryByText(/Pick the system/)).toBeNull();
  });

  it("shows the letter and a labelled Hide or Show next to others", async () => {
    const view = await row(false);
    expect(view.getByText("A")).toBeTruthy();
    expect(view.getByRole("button", { name: "Hide query A" }).textContent).toBe("Hide");
    cleanup();
    const hidden = await row(true, true);
    expect(hidden.getByRole("button", { name: "Show query A" }).textContent).toBe("Show");
  });
});

describe("New dashboard (DEF-26)", () => {
  it("marks every field that can stop the save as required", async () => {
    const view = await renderPlugin({
      ui: <CreateDashboardDialog open onOpenChange={() => {}} systems={[]} />,
      apis: [catalog(), mockApi(DashboardsApi, {})],
    });
    fireEvent.click(await view.findByRole("button", { name: "Create dashboard" }));
    await view.findByText("Enter a title.");
    const invalid = [...document.querySelectorAll<HTMLElement>("[aria-invalid=true]")];
    expect(invalid).toHaveLength(2);
    for (const field of invalid) {
      const label = document.querySelector(`label[for="${CSS.escape(field.id)}"]`);
      expect(label?.textContent).toContain("*");
    }
  });

  it("gives every way to start its own icon", async () => {
    await renderPlugin({
      ui: <CreateDashboardDialog open onOpenChange={() => {}} systems={[]} />,
      apis: [catalog(), mockApi(DashboardsApi, {})],
    });
    const icons = [...document.querySelectorAll('[role="radio"] svg')].map((icon) =>
      icon.getAttribute("class"),
    );
    expect(icons.length).toBeGreaterThanOrEqual(3);
    expect(new Set(icons).size).toBe(icons.length);
  });
});

describe("searching the dashboards (DEF-24)", () => {
  it("offers to clear a search without a match", async () => {
    const { panels: _panels, settings: _settings, ...summary } = dashboard;
    const view = await renderPlugin({
      ui: <DashboardsListPage />,
      apis: [
        catalog(),
        mockApi(DashboardsApi, {
          listDashboards: async () => ({ dashboards: [{ ...summary, panelCount: 1 }] }),
          getHomePins: async () => ({ source: "none", dashboards: [], globalDashboards: [] }),
        }),
      ],
    });
    await view.findByText("Shop");
    // Bun + React quirk: focus first and finish with a keyup.
    const search = view.getByRole("searchbox");
    act(() => {
      search.focus();
      fireEvent.focusIn(search);
    });
    fireEvent.change(search, { target: { value: "zzz" } });
    fireEvent.keyUp(search, { key: "z" });
    expect(await view.findByText("No dashboards match")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Clear filters" }));
    expect(await view.findByText("Shop")).toBeTruthy();
  });
});
