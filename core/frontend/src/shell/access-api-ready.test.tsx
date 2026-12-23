import { NO_TEAM_GRANTS } from "@checkstack/common";
import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { useMemo, useState, type ReactNode } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import {
  ApiProvider,
  ApiRegistryBuilder,
  PlaceholderApiBoundary,
  accessApiRef,
  placeholderApi,
  type AccessApi,
} from "@checkstack/frontend-api";
import type { GatePrincipal } from "@checkstack/common";
import { AccessApiReady } from "./AccessApiReady";

afterEach(() => cleanup());

const principal: GatePrincipal = {
  isAuthenticated: true,
  accessRules: ["*"],
  isInAnyTeam: true,
  managesAnyTeam: true,
  teamGrants: NO_TEAM_GRANTS,
};

function allowed() {
  return { loading: false, allowed: true };
}

/** The shell's hook-free placeholder (registered before the auth plugin). */
function placeholder(): AccessApi {
  return placeholderApi<AccessApi>({
    useAccess: allowed,
    useCanAccessType: allowed,
    useSurfaceAccess: allowed,
    useUsableAccess: allowed,
    useGateAccess: allowed,
    useGatePrincipal: () => ({ loading: false, principal }),
    useResourceAccess: () => ({
      loading: false,
      hasGlobal: true,
      canAccess: () => true,
    }),
    useIsAuthenticated: () => ({ loading: false, isAuthenticated: true }),
    useProcedureAccess: allowed,
  });
}

/** The auth plugin's AccessApi: calls hooks, which the placeholder does not. */
function useAllowed() {
  const [value] = useState(true);
  return useMemo(() => ({ loading: false, allowed: value }), [value]);
}
function real(): AccessApi {
  return {
    ...placeholder(),
    useAccess: useAllowed,
    useGateAccess: useAllowed,
    useGatePrincipal: () => {
      const [loaded] = useState(principal);
      return useMemo(() => ({ loading: false, principal: loaded }), [loaded]);
    },
  };
}

/** The auth plugin's AccessApi while the caller's access rules are being fetched. */
function realWithFacts({ loading }: { loading: boolean }): AccessApi {
  return {
    ...real(),
    useGatePrincipal: () => {
      const [loaded] = useState(principal);
      return useMemo(() => ({ loading, principal: loaded }), [loading, loaded]);
    },
  };
}

/** Stands in for shell chrome with local state, like the command palette. */
function Palette() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button onClick={() => setOpen(true)}>Open search</button>
      {open && <div role="dialog">palette</div>}
    </div>
  );
}

function Host({
  api,
  pluginsInitializing,
  localPluginsLoading = pluginsInitializing,
  gated,
  children = <Palette />,
}: {
  api: AccessApi;
  pluginsInitializing: boolean;
  /** True until every bundled plugin has registered (default: as initializing). */
  localPluginsLoading?: boolean;
  gated: boolean;
  children?: ReactNode;
}) {
  // Every plugin registration rebuilds the registry, as App.tsx does.
  const registry = new ApiRegistryBuilder().register(accessApiRef, api).build();
  return (
    <ApiProvider registry={registry}>
      <PlaceholderApiBoundary>
        {gated ? (
          <AccessApiReady
            localPluginsLoading={localPluginsLoading}
            pluginsInitializing={pluginsInitializing}
            fallback={<p>skeleton</p>}
          >
            {children}
          </AccessApiReady>
        ) : (
          children
        )}
      </PlaceholderApiBoundary>
    </ApiProvider>
  );
}

describe("shell chrome across the AccessApi swap and plugin registration", () => {
  it("does not mount the shell until the real AccessApi has replaced the placeholder", () => {
    const view = render(
      <Host api={placeholder()} pluginsInitializing gated />,
    );
    expect(view.queryByText("Open search")).toBeNull();
    expect(view.getByText("skeleton")).toBeTruthy();
  });

  it("keeps the open palette and its DOM node while later plugins register", () => {
    const view = render(<Host api={placeholder()} pluginsInitializing gated />);
    // The auth plugin registers: the placeholder is replaced.
    act(() => {
      view.rerender(
        <Host
          api={real()}
          pluginsInitializing
          localPluginsLoading={false}
          gated
        />,
      );
    });
    const trigger = view.getByText("Open search");
    fireEvent.click(trigger);
    expect(view.getByRole("dialog")).toBeTruthy();

    // Every remaining plugin registers: a fresh registry per registration,
    // then loading finishes.
    for (let index = 0; index < 5; index++) {
      act(() => {
        view.rerender(
          <Host
            api={real()}
            pluginsInitializing
            localPluginsLoading={false}
            gated
          />,
        );
      });
    }
    act(() => {
      view.rerender(<Host api={real()} pluginsInitializing={false} gated />);
    });
    expect(view.getByRole("dialog")).toBeTruthy();
    expect(view.getByText("Open search")).toBe(trigger);
  });

  // The sidebar's entries come from the plugins: a shell mounted while some are
  // still registering showed only "Home" and "Problems" and then grew.
  it("keeps the loader until every bundled plugin has registered, even after the auth swap", () => {
    const view = render(
      <Host
        api={real()}
        pluginsInitializing
        localPluginsLoading
        gated
      />,
    );
    expect(view.queryByText("Open search")).toBeNull();
    expect(view.getByText("skeleton")).toBeTruthy();
    act(() => {
      view.rerender(
        <Host
          api={real()}
          pluginsInitializing
          localPluginsLoading={false}
          gated
        />,
      );
    });
    // Runtime remotes still loading do not hold the shell back.
    expect(view.getByText("Open search")).toBeTruthy();
  });

  // The sidebar filters by the caller's access: a shell mounted while the rules
  // were still loading showed only the ungated entries (2 of 7) and grew.
  it("keeps the loader until the caller's access facts have arrived, then latches open", () => {
    const view = render(
      <Host
        api={realWithFacts({ loading: true })}
        pluginsInitializing={false}
        gated
      />,
    );
    expect(view.queryByText("Open search")).toBeNull();
    expect(view.getByText("skeleton")).toBeTruthy();
    act(() => {
      view.rerender(
        <Host
          api={realWithFacts({ loading: false })}
          pluginsInitializing={false}
          gated
        />,
      );
    });
    expect(view.getByText("Open search")).toBeTruthy();
    // A later refetch of the facts must not put the loader over the shell.
    act(() => {
      view.rerender(
        <Host
          api={realWithFacts({ loading: true })}
          pluginsInitializing={false}
          gated
        />,
      );
    });
    expect(view.getByText("Open search")).toBeTruthy();
    expect(view.queryByText("skeleton")).toBeNull();
  });

  it("opens once no auth plugin is coming (loading finished on the placeholder)", () => {
    const view = render(
      <Host api={placeholder()} pluginsInitializing={false} gated />,
    );
    expect(view.getByText("Open search")).toBeTruthy();
  });

  // The mechanism behind the bug: with the shell mounted under the placeholder,
  // the boundary's remount on the swap throws the open palette away.
  it("loses the palette when the shell mounts before the swap (no gate)", () => {
    const view = render(
      <Host api={placeholder()} pluginsInitializing gated={false} />,
    );
    const trigger = view.getByText("Open search");
    fireEvent.click(trigger);
    expect(view.getByRole("dialog")).toBeTruthy();
    act(() => {
      view.rerender(<Host api={real()} pluginsInitializing gated={false} />);
    });
    expect(view.queryByRole("dialog")).toBeNull();
    expect(view.getByText("Open search")).not.toBe(trigger);
  });
});
