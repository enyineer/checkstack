import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import {
  SettingsPageContext,
  type SettingsPageView,
} from "@checkstack/frontend-api";
import { SettingsPageLayout, SettingsSection } from "./SettingsPageLayout";
import { EmptyState } from "./EmptyState";

/**
 * Inside the settings shell the descriptor's title and description win, so a
 * page and its nav entry agree. A sub-route of the page (the plugin install
 * wizard, a provider's connections) is its own page and keeps its own title.
 */
const view = (overrides: Partial<SettingsPageView> = {}): SettingsPageView => ({
  pageId: "plugins",
  title: "Plugins",
  description: "Plugins running on this instance.",
  layout: "stack",
  sections: [
    { id: "installed", label: "Installed", description: "", href: "/settings/plugins/installed" },
  ],
  activeSectionId: undefined,
  ...overrides,
});

function renderLayout({ pageView }: { pageView: SettingsPageView }) {
  return render(
    <MemoryRouter>
      <SettingsPageContext.Provider value={pageView}>
        <SettingsPageLayout title="Install plugin" description="From npm or a tarball.">
          <p>body</p>
        </SettingsPageLayout>
      </SettingsPageContext.Provider>
    </MemoryRouter>,
  );
}

afterEach(() => cleanup());

describe("SettingsPageLayout title", () => {
  it("uses the descriptor's title and description on the page itself", () => {
    const { container, getByText } = renderLayout({ pageView: view() });
    expect(container.querySelector("h1")?.textContent).toBe("Plugins");
    expect(getByText("Plugins running on this instance.")).toBeTruthy();
  });

  it("keeps the sub-route's own title and description", () => {
    const { container, getByText, queryByText } = renderLayout({
      pageView: view({ subRoute: true }),
    });
    expect(container.querySelector("h1")?.textContent).toBe("Install plugin");
    expect(getByText("From npm or a tarball.")).toBeTruthy();
    expect(queryByText("Plugins running on this instance.")).toBeNull();
  });
});

describe("SettingsPageLayout create action", () => {
  function renderCreate({ empty }: { empty: boolean }) {
    return render(
      <MemoryRouter>
        <SettingsPageLayout
          title="Satellites"
          actions={<button type="button">Follow</button>}
          createAction={<button type="button">Create satellite</button>}
        >
          {empty ? (
            <EmptyState
              title="No satellites"
              ownsCreateAction
              actions={<button type="button">Create satellite</button>}
            />
          ) : (
            <p>rows</p>
          )}
        </SettingsPageLayout>
      </MemoryRouter>,
    );
  }

  it("renders the create action in the header beside the other actions", () => {
    const { getAllByRole, getByRole } = renderCreate({ empty: false });
    expect(getAllByRole("button", { name: "Create satellite" })).toHaveLength(1);
    expect(getByRole("button", { name: "Follow" })).toBeTruthy();
  });

  it("offers the create action once while an empty state owns it", () => {
    const { getAllByRole, getByRole } = renderCreate({ empty: true });
    expect(getAllByRole("button", { name: "Create satellite" })).toHaveLength(1);
    // Non-create header actions are untouched.
    expect(getByRole("button", { name: "Follow" })).toBeTruthy();
  });
});

describe("SettingsPageLayout section tabs", () => {
  const tabsView = (overrides: Partial<SettingsPageView> = {}): SettingsPageView =>
    view({
      pageId: "access",
      title: "Teams and access",
      layout: "tabs",
      sections: [
        { id: "teams", label: "Teams", description: "", href: "/settings/access/teams" },
        { id: "roles", label: "Roles", description: "", href: "/settings/access/roles" },
      ],
      activeSectionId: "teams",
      ...overrides,
    });

  it("renders the section tabs on the page itself", () => {
    const { queryByRole } = renderLayout({ pageView: tabsView() });
    expect(queryByRole("tablist")).not.toBeNull();
  });

  it("omits the tab strip on a sub-route such as the role editor", () => {
    const { queryByRole } = renderLayout({
      pageView: tabsView({ subRoute: true, activeSectionId: undefined }),
    });
    expect(queryByRole("tablist")).toBeNull();
  });
});

describe("SettingsSection alone on its page", () => {
  const page = ({ second = false }: { second?: boolean }) => (
    <MemoryRouter>
      <SettingsPageContext.Provider value={view()}>
        <SettingsPageLayout>
          <SettingsSection
            id="installed"
            title="Installed plugins"
            description="What runs here."
            actions={<button type="button">Refresh</button>}
          >
            rows
          </SettingsSection>
          {second && (
            <SettingsSection id="log" title="Log" description="What happened.">
              log
            </SettingsSection>
          )}
        </SettingsPageLayout>
      </SettingsPageContext.Provider>
    </MemoryRouter>
  );

  it("hides its header text, keeps its name for assistive technology and its actions", () => {
    const { getByRole, queryByText } = render(page({}));
    expect(getByRole("heading", { name: "Installed plugins" }).className).toBe("sr-only");
    expect(queryByText("What runs here.")).toBeNull();
    expect(getByRole("button", { name: "Refresh" })).toBeTruthy();
    expect(getByRole("region", { name: "Installed plugins" })).toBeTruthy();
  });

  it("shows every header as soon as there are two", () => {
    const { getByRole, getByText } = render(page({ second: true }));
    expect(getByRole("heading", { name: "Installed plugins" }).className).not.toContain("sr-only");
    expect(getByRole("heading", { name: "Log" }).className).not.toContain("sr-only");
    expect(getByText("What runs here.")).toBeTruthy();
  });

  it("keeps a title that says something of its own", () => {
    const { getByRole } = render(
      <MemoryRouter>
        <SettingsPageContext.Provider value={view()}>
          <SettingsPageLayout>
            <SettingsSection id="log" title="Account history" keepTitle>
              log
            </SettingsSection>
          </SettingsPageLayout>
        </SettingsPageContext.Provider>
      </MemoryRouter>,
    );
    expect(getByRole("heading", { name: "Account history" }).className).not.toContain("sr-only");
  });
});
