import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import {
  SettingsPageContext,
  type SettingsPageView,
} from "@checkstack/frontend-api";
import { SettingsPageLayout } from "./SettingsPageLayout";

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
    expect(container.querySelector("h2")?.textContent).toBe("Plugins");
    expect(getByText("Plugins running on this instance.")).toBeTruthy();
  });

  it("keeps the sub-route's own title and description", () => {
    const { container, getByText, queryByText } = renderLayout({
      pageView: view({ subRoute: true }),
    });
    expect(container.querySelector("h2")?.textContent).toBe("Install plugin");
    expect(getByText("From npm or a tarball.")).toBeTruthy();
    expect(queryByText("Plugins running on this instance.")).toBeNull();
  });
});

describe("SettingsPageLayout header actions", () => {
  function renderActions({ emptyStateOwnsActions }: { emptyStateOwnsActions?: boolean }) {
    return render(
      <MemoryRouter>
        <SettingsPageLayout
          title="Satellites"
          actions={<button type="button">Create satellite</button>}
          emptyStateOwnsActions={emptyStateOwnsActions}
        >
          <p>body</p>
        </SettingsPageLayout>
      </MemoryRouter>,
    );
  }

  it("renders the header actions by default", () => {
    const { getAllByRole } = renderActions({});
    expect(getAllByRole("button", { name: "Create satellite" })).toHaveLength(1);
  });

  it("hides the header actions while the empty state owns the call to action", () => {
    const { queryByRole } = renderActions({ emptyStateOwnsActions: true });
    expect(queryByRole("button", { name: "Create satellite" })).toBeNull();
  });
});
