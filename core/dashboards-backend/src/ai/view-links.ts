import { resolveRoute, trimTrailingSlashes } from "@checkstack/common";
import { signInPathReturningTo } from "@checkstack/auth-common";
import { dashboardsRoutes, type Dashboard } from "@checkstack/dashboards-common";

/** Links an agent can open in a browser tool to look at a dashboard. */
export interface DashboardViewLinks {
  /** The dashboard in the app (needs a signed-in session in that browser). */
  viewUrl: string;
  /**
   * The sign-in page; after the USER signs in there it opens the dashboard.
   * Open it when `viewUrl` shows a sign-in page or "not found".
   */
  signInUrl: string;
  /** Viewable without signing in; only for dashboards published as public. */
  publicUrl?: string;
}

/**
 * The app's public origin (`BASE_URL`, where the UI is served), without a
 * trailing slash.
 */
export function appBaseUrl({ env = process.env }: { env?: Record<string, string | undefined> } = {}): string {
  return trimTrailingSlashes((env.BASE_URL || "http://localhost:3000"));
}

export function dashboardViewLinks({
  baseUrl,
  dashboard,
}: {
  baseUrl: string;
  dashboard: Pick<Dashboard, "id" | "visibility">;
}): DashboardViewLinks {
  const viewPath = resolveRoute(dashboardsRoutes.routes.view, {
    dashboardId: dashboard.id,
  });
  return {
    viewUrl: `${baseUrl}${viewPath}`,
    signInUrl: `${baseUrl}${signInPathReturningTo({ returnPath: viewPath })}`,
    ...(dashboard.visibility === "public"
      ? {
          publicUrl: `${baseUrl}${resolveRoute(dashboardsRoutes.routes.publicView, {
            dashboardId: dashboard.id,
          })}`,
        }
      : {}),
  };
}

/**
 * How to look at a dashboard with a browser tool. Returned with the links so a
 * vision-capable agent can check its own work; written for the model.
 */
export const VISUAL_INSPECTION_STEPS =
  "If you have browser tools and can see images, check the dashboard visually: " +
  "open viewUrl (publicUrl needs no sign-in). If the page shows a sign-in form or " +
  "\"Dashboard not found\", the browser is not signed in: open signInUrl and ask the " +
  "user to sign in in that browser themselves, then wait for them to confirm; never " +
  "ask for, type or store their password or a session token. After the panels finish " +
  "loading (a few seconds), take a screenshot at a desktop width (about 1440px) and " +
  "check that every panel shows data instead of 'No data' or an error, titles and " +
  "axis labels are readable, related panels line up in rows, and nothing is cramped or " +
  "has large empty gaps. Fix problems by proposing the changed panel list again.";
