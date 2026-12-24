import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import { useGlobalScope } from "@checkstack/frontend-api";
import { GlobalScopeProvider } from "./GlobalScopeProvider";

afterEach(cleanup);

let go: (to: string) => void = () => {};

function Reader() {
  const { search } = useLocation();
  const navigate = useNavigate();
  go = (to) => void navigate(to);
  return (
    <output>
      {useGlobalScope().environmentId ?? "all"}|{search}
    </output>
  );
}

function Shell() {
  const { pathname } = useLocation();
  return (
    <GlobalScopeProvider
      pathname={pathname}
      routeScope={{ environment: pathname === "/systems", time: false }}
    >
      <Reader />
    </GlobalScopeProvider>
  );
}

describe("GlobalScopeProvider", () => {
  it("keeps the chosen environment for the sidebar on a page without the switch", async () => {
    const view = render(
      <MemoryRouter initialEntries={["/systems?env=prod"]}>
        <Shell />
      </MemoryRouter>,
    );
    const shown = () => view.getByRole("status").textContent;
    expect(shown()).toBe("prod|?env=prod");

    // The address stays clean: this page has no environment to share.
    await act(async () => go("/settings/teams"));
    expect(shown()).toBe("prod|");

    await act(async () => go("/systems"));
    expect(shown()).toBe("prod|?env=prod");

    await act(async () => go("/systems?env=all"));
    await act(async () => go("/settings/teams"));
    expect(shown()).toBe("all|");
  });
});
