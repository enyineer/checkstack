/**
 * THE one place that builds a link to the documentation. Nothing else writes a
 * docs path (`/checkstack/...`) or the address of the published docs site;
 * `scripts/check-docs-links.ts` fails when something does.
 *
 * The docs are served TWICE, from the same build:
 *
 * - by every Checkstack instance, same-origin at `/checkstack/*` (the image
 *   ships `docs/dist` and the backend mounts it, see `CHECKSTACK_DOCS_DIST`).
 *   An in-app link is a path ({@link docsPath}), so it works on the operator's
 *   own domain, behind their proxy and without internet access, and shows the
 *   docs of the version that is running.
 * - on the public docs site ({@link DOCS_SITE_URL}). A link that leaves the app
 *   (a command line message, an email, a log line, a copied snippet) is an
 *   absolute URL ({@link docsUrl}), because a bare path would resolve against
 *   nothing there.
 *
 * A page is named by a slug from {@link APP_DOC_SLUGS}, so renaming or moving a
 * doc page fails the guard instead of silently 404-ing a link in the app. A
 * slug is the path under the docs content root WITHOUT the `/checkstack` base
 * and WITHOUT a trailing slash, e.g. `user-guide/concepts/teams-and-access`.
 */
export const APP_DOC_SLUGS = {
  userGuideHome: "user-guide",
  teamsAndAccess: "user-guide/concepts/teams-and-access",
  apiKeys: "user-guide/reference/api-keys",
  systemsAndGroups: "user-guide/concepts/systems-and-groups",
  environments: "user-guide/concepts/environments",
  healthChecks: "user-guide/concepts/health-checks",
  slo: "user-guide/concepts/slo",
  incidents: "user-guide/concepts/incidents",
  automations: "user-guide/concepts/automations",
  integrations: "user-guide/concepts/integrations",
  findabilityTelemetry: "user-guide/reference/findability-telemetry",
  satelliteImages: "user-guide/installation/images",
  scriptSandbox: "developer-guide/security/script-sandbox",
  customDomain: "user-guide/guides/serve-a-status-page-on-a-custom-domain",
  runBrowserChecks: "user-guide/guides/run-browser-checks",
  monitorContainers: "user-guide/guides/monitor-containers",
  shipLogs: "user-guide/guides/ship-logs",
  usageReporting: "user-guide/reference/usage-reporting",
  authenticationStrategies: "user-guide/reference/authentication-strategies",
  bootRules: "developer-guide/reference/boot-rules",
  dependencyDirection: "developer-guide/architecture/dependency-direction",
  teamsDeveloperGuide: "developer-guide/backend/teams",
} as const;

export type AppDocSlugKey = keyof typeof APP_DOC_SLUGS;
export type AppDocSlug = (typeof APP_DOC_SLUGS)[AppDocSlugKey];

/** Where the docs build is mounted on every instance. */
export const DOCS_BASE_PATH = "/checkstack";

/** The public docs site, for a link that leaves the app. */
export const DOCS_SITE_URL = `https://enyineer.github.io${DOCS_BASE_PATH}`;

function pageSuffix({
  slug,
  anchor,
}: {
  slug: AppDocSlug;
  anchor?: string;
}): string {
  return `${slug}/${anchor === undefined ? "" : `#${anchor}`}`;
}

/**
 * The same-origin URL of a docs page (and a heading of it) inside the app. The
 * backend serves the Astro Starlight build at `/checkstack/*`, and Starlight
 * pages are directory routes, so the path ends in a slash:
 * `/checkstack/<slug>/#<anchor>`.
 */
export function docsPath({
  slug,
  anchor,
}: {
  slug: AppDocSlug;
  anchor?: string;
}): string {
  return `${DOCS_BASE_PATH}/${pageSuffix({ slug, anchor })}`;
}

/**
 * The absolute URL of the same page on the public docs site, for text that is
 * read outside the app (a CLI message, a log line, a copied instruction).
 */
export function docsUrl({
  slug,
  anchor,
}: {
  slug: AppDocSlug;
  anchor?: string;
}): string {
  return `${DOCS_SITE_URL}/${pageSuffix({ slug, anchor })}`;
}
