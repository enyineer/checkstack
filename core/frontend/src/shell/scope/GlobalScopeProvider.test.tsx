import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import {
  useGlobalScope,
  useReportDefaultEnvironment,
  useReportEnvironmentDirectory,
  type EnvironmentEntry,
} from "@checkstack/frontend-api";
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

  describe("with an environment that is gone", () => {
    const PROD = [{ id: "prod", name: "Production" }];

    function Reports({ environments }: { environments: EnvironmentEntry[] | undefined }) {
      useReportEnvironmentDirectory({ environments });
      useReportDefaultEnvironment({ source: "user", environmentId: "deleted" });
      useReportDefaultEnvironment({ source: "organization", environmentId: "prod" });
      return null;
    }
    const show = ({ at, environments }: { at: string; environments: EnvironmentEntry[] | undefined }) =>
      render(
        <MemoryRouter initialEntries={[at]}>
          <GlobalScopeProvider pathname="/systems" routeScope={{ environment: true, time: false }}>
            <Reports environments={environments} />
            <Reader />
          </GlobalScopeProvider>
        </MemoryRouter>,
      ).getByRole("status").textContent;

    it("uses the organization's default instead of the user's", () => {
      expect(show({ at: "/systems", environments: PROD })).toBe("prod|");
    });

    it("ignores it in the address, and keeps an explicit all", () => {
      expect(show({ at: "/systems?env=deleted", environments: PROD })).toBe("prod|?env=deleted");
      cleanup();
      expect(show({ at: "/systems?env=all", environments: PROD })).toBe("all|?env=all");
    });

    it("keeps the choice while the environments are not loaded", () => {
      expect(show({ at: "/systems", environments: undefined })).toBe("deleted|");
    });
  });
});
