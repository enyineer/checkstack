import {
  mergeRoutes,
  resolveRoute,
  settingsRouteMap,
  settingsSectionRoute,
  type PluginRoutes,
  type RouteDefinition,
} from "@checkstack/common";
import { gitopsKindRegistrySection, gitopsSettingsPage } from "./settings";

/**
 * The GitOps file reference (kind registry): a section of Settings > Developer tools (contributed to
 * the api-docs page) served on its own page, derived from the contribution.
 */
const kindsRoute = settingsSectionRoute(gitopsKindRegistrySection);
if (kindsRoute === undefined) {
  throw new Error("gitopsKindRegistrySection must declare its own route");
}
const kindRegistryRoutes: PluginRoutes<{ kinds: RouteDefinition<never> }> = {
  pluginId: kindsRoute.pluginId,
  // The kind registry page takes no params.
  routes: { kinds: kindsRoute as RouteDefinition<never> },
};

/**
 * Route definitions for the gitops plugin (Settings), derived from the settings
 * page descriptor. The GitOps page has Providers and Sync status sections
 * (`/settings/gitops/<section>`); GitOps secrets are managed on Settings >
 * Secrets.
 */
export const gitopsRoutes = mergeRoutes(
  settingsRouteMap(gitopsSettingsPage),
  kindRegistryRoutes,
);

/**
 * Where an old GitOps URL lands: the old Secrets tab moved to Settings >
 * Secrets filtered to GitOps usage; providers and status are sections.
 */
export function gitopsLegacyRedirect({
  tab,
  search,
}: {
  tab: string | undefined;
  search: URLSearchParams;
}): string {
  const rest = new URLSearchParams(search);
  rest.delete("tab");
  if (tab === "secrets") {
    rest.set("usedBy", "gitops");
    return `/settings/secrets?${rest.toString()}`;
  }
  const path =
    tab === "providers" || tab === "status"
      ? resolveRoute(gitopsRoutes.routes.section, { section: tab })
      : resolveRoute(gitopsRoutes.routes.home);
  const query = rest.toString();
  return query === "" ? path : `${path}?${query}`;
}

/** Query-aware redirects the gitops frontend registers. */
export const gitopsLegacyRedirects: ReadonlyArray<{
  from: string;
  to: (context: { search: URLSearchParams }) => string;
}> = [
  {
    from: "/gitops/providers",
    to: ({ search }) => gitopsLegacyRedirect({ tab: "providers", search }),
  },
  {
    from: "/gitops/secrets",
    to: ({ search }) => gitopsLegacyRedirect({ tab: "secrets", search }),
  },
  {
    from: "/gitops/status",
    to: ({ search }) => gitopsLegacyRedirect({ tab: "status", search }),
  },
];
