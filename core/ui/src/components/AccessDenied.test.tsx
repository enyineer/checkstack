import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import {
  type AccessApi,
  accessApiRef,
  ApiProvider,
  ApiRegistryBuilder,
  type ParentPage,
} from "@checkstack/frontend-api";
import { PageContextContext } from "@checkstack/frontend-api/host";
import { AccessDenied } from "./AccessDenied";

afterEach(() => cleanup());

describe("AccessDenied", () => {
  it("names the page, gives one reason and one person to ask, and a way on", () => {
    const { container, getByRole, getByText } = render(
      <MemoryRouter>
        <AccessDenied
          pageTitle="Secrets"
          reason="You need the right to manage secrets to open this page."
          ask="Ask an administrator."
        />
      </MemoryRouter>,
    );
    expect(container.querySelector("h1")?.textContent).toBe("Secrets");
    expect(getByText("Access denied")).toBeTruthy();
    expect(
      getByText(
        "You need the right to manage secrets to open this page. Ask an administrator.",
      ),
    ).toBeTruthy();
    expect(getByRole("link", { name: "Go to Home" }).getAttribute("href")).toBe("/");
  });

  it("leaves the h1 to the page header when it sits below one", () => {
    const { container } = render(<AccessDenied />);
    expect(container.querySelector("h1")).toBeNull();
  });

  it("offers Go back only when the app has a page to go back to", () => {
    const denied = (
      <MemoryRouter>
        <AccessDenied />
      </MemoryRouter>
    );
    const first = render(denied);
    expect(first.queryByRole("button", { name: "Go back" })).toBeNull();
    cleanup();
    globalThis.history.replaceState({ idx: 2 }, "");
    try {
      expect(render(denied).getByRole("button", { name: "Go back" })).toBeTruthy();
    } finally {
      globalThis.history.replaceState(null, "");
    }
  });

  describe("on a page below another one", () => {
    const show = ({ parentPage, allowed }: { parentPage: ParentPage; allowed: boolean }) => {
      const access: Pick<AccessApi, "useGateAccess"> = {
        useGateAccess: () => ({ loading: false, allowed }),
      };
      const noop = () => {};
      return render(
        <ApiProvider
          registry={new ApiRegistryBuilder().register(accessApiRef, access as AccessApi).build()}
        >
          <MemoryRouter>
            <PageContextContext.Provider
              value={{
                value: { routeId: "x.edit", path: "/x/1", params: {}, trail: [], subjects: [], hasContent: true, parentPage },
                setRouteLabel: noop,
                setInsertedCrumbs: noop,
                setSubjects: noop,
                setWithoutContent: noop,
              }}
            >
              <AccessDenied />
            </PageContextContext.Provider>
          </MemoryRouter>
        </ApiProvider>,
      );
    };
    const systems = { label: "Systems", to: "/systems" };

    it("leads back to that page, as a page that is not found does", () => {
      // Regression: the breadcrumbs go away on a closed page, and nothing led back.
      const view = show({ parentPage: systems, allowed: false });
      expect(view.getByRole("link", { name: "Back to Systems" }).getAttribute("href")).toBe("/systems");
      expect(view.getByRole("link", { name: "Go to Home" })).toBeTruthy();
    });

    it("does not lead to a page that is closed as well", () => {
      const gated = { ...systems, gate: { signedIn: true } as const };
      expect(show({ parentPage: gated, allowed: false }).queryByRole("link", { name: /Back to/ })).toBeNull();
      cleanup();
      expect(show({ parentPage: gated, allowed: true }).getByRole("link", { name: /Back to/ })).toBeTruthy();
    });
  });

  it("renders without a router, without buttons", () => {
    const { queryByRole, getByText } = render(<AccessDenied />);
    expect(getByText("Access denied")).toBeTruthy();
    expect(queryByRole("link")).toBeNull();
  });
});
