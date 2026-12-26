import { resolveRoute, settingsSectionRouteMap } from "@checkstack/common";
import { usageReportingSettingsSection } from "./settings";

/**
 * Usage reporting routes: the Usage reports tab of Settings > About this
 * installation, where a platform admin chooses what is reported and previews
 * it. Derived from the section contribution.
 */
export const usageReportingRoutes = settingsSectionRouteMap(
  usageReportingSettingsSection,
);

/**
 * The old page had sections with their own address
 * (`/settings/usage-reporting/last-report`). They are cards of the tab now, so
 * the address opens the tab and scrolls to the card.
 */
export const usageReportingLegacyRedirects: ReadonlyArray<{
  from: string;
  to: (context: { params: Record<string, string>; search: URLSearchParams }) => string;
}> = [
  {
    from: "/settings/usage-reporting/:section",
    to: ({ params, search }) => {
      const query = search.toString();
      return `${resolveRoute(usageReportingRoutes.routes.settings)}${query === "" ? "" : `?${query}`}#section-${params.section}`;
    },
  },
];
