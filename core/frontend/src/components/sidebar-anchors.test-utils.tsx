import { MemoryRouter } from "react-router";
import {
  ApiProvider,
  ApiRegistryBuilder,
  ShellNavigationContext,
  accessApiRef,
} from "@checkstack/frontend-api";
import {
  cleanup,
  createPersonaAccessApi,
  render,
  type Persona,
} from "@checkstack/test-utils-frontend";
import { Sidebar } from "./Sidebar";

/**
 * Asks the real sidebar for one `data-tour` entry, as the tour's "Show me where"
 * does, and says whether a person would see it: the entry is there and not in a
 * folded group. Uses the plugins registered with `hostPluginRegistry`.
 */
export function sidebarShowsAnchor({
  anchor,
  at,
  mode,
  persona,
}: {
  anchor: string;
  /** The page the person is on. */
  at: string;
  mode: "docked" | "rail";
  persona: Persona;
}): boolean {
  const registry = new ApiRegistryBuilder()
    .register(accessApiRef, createPersonaAccessApi({ persona }))
    .build();
  const view = render(
    <ApiProvider registry={registry}>
      <MemoryRouter initialEntries={[at]}>
        <ShellNavigationContext.Provider
          value={{
            mobileNavOpen: false,
            reveal: { anchor, nonce: 1 },
            revealNavEntry: () => {},
            clearReveal: () => {},
          }}
        >
          <Sidebar
            mobileOpen={false}
            onMobileOpenChange={() => {}}
            mode={mode}
            onModeChange={() => {}}
          />
        </ShellNavigationContext.Provider>
      </MemoryRouter>
    </ApiProvider>,
  );
  const entry = view.container.querySelector(`[data-tour="${anchor}"]`);
  const shown = entry !== null && entry.closest("[hidden]") === null;
  cleanup();
  return shown;
}
