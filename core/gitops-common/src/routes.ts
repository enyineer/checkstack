import { createRoutes, IaNodes, resolveRoute } from "@checkstack/common";

/**
 * Route definitions for the gitops plugin (Settings). The GitOps page has
 * Providers and Sync status sections (`/settings/gitops/<section>`); GitOps
 * secrets are managed on Settings > Secrets. The kind registry is a section
 * of Settings > Developer tools (contributed to the api-docs page).
 */
export const gitopsRoutes = createRoutes(
  "gitops",
  {
    home: {
      path: "/gitops",
      ia: {
        parent: IaNodes.settingsOrganization,
        label: "GitOps",
        order: 5,
        keywords: ["git", "repository", "sync", "provenance"],
        sections: [
          { id: "providers", label: "Providers" },
          { id: "status", label: "Sync status" },
        ],
      },
      legacy: ["/gitops"],
    },
    section: {
      path: "/gitops/:section",
      ia: {
        parent: IaNodes.settingsOrganization,
        label: "GitOps",
        listed: false,
      },
    },
    kinds: {
      path: "/developer/kind-registry",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Kind registry",
        listed: false,
        keywords: ["GitOps", "kinds", "schema"],
      },
      legacy: ["/gitops/kinds", "/settings/kind-registry"],
    },
  },
  { mount: "/settings" },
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
