import { resolveRoute, settingsRouteMap } from "@checkstack/common";

import { backstageSettingsPage } from "./settings";

/**
 * Routes of the Backstage settings page: `settings` is `/settings/backstage`,
 * `backstageSetup` and `backstageLinks` its two tabs.
 *
 * @public Another plugin links to the page with it.
 */
export const backstageRoutes = settingsRouteMap(backstageSettingsPage);

/**
 * The old setup page had sections with their own address
 * (`/settings/backstage-setup/team-sync`). They are cards of the Setup tab now,
 * so the address opens the tab and scrolls to the card.
 */
export const backstageLegacyRedirects: ReadonlyArray<{
  from: string;
  to: (context: { params: Record<string, string>; search: URLSearchParams }) => string;
}> = [
  {
    from: "/settings/backstage-setup/:section",
    to: ({ params, search }) => {
      const query = search.toString();
      return `${resolveRoute(backstageRoutes.routes.backstageSetup)}${query === "" ? "" : `?${query}`}#section-${params.section}`;
    },
  },
];
