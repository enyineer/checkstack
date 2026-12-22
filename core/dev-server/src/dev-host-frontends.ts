/**
 * The platform's frontends the dev shell loads next to the plugin under
 * development, so a contribution shows up inside its host's own pages: exactly
 * what `core/frontend` bundles for a real instance, plus the default plugins
 * this package depends on.
 *
 * Literal `import()` calls on purpose: Vite pre-bundles what it can see, and
 * each specifier must resolve from THIS package (under an isolated
 * `node_modules` the plugin cannot reach these packages, and need not).
 * `dev-host.test.ts` keeps the list equal to the package's dependencies.
 */
export const HOST_FRONTENDS: Record<string, () => Promise<unknown>> = {
  "@checkstack/about-frontend": () => import("@checkstack/about-frontend"),
  "@checkstack/ai-frontend": () => import("@checkstack/ai-frontend"),
  "@checkstack/announcement-frontend": () => import("@checkstack/announcement-frontend"),
  "@checkstack/anomaly-frontend": () => import("@checkstack/anomaly-frontend"),
  "@checkstack/api-docs-frontend": () => import("@checkstack/api-docs-frontend"),
  "@checkstack/auth-frontend": () => import("@checkstack/auth-frontend"),
  "@checkstack/automation-frontend": () => import("@checkstack/automation-frontend"),
  "@checkstack/cache-frontend": () => import("@checkstack/cache-frontend"),
  "@checkstack/catalog-frontend": () => import("@checkstack/catalog-frontend"),
  "@checkstack/command-frontend": () => import("@checkstack/command-frontend"),
  "@checkstack/dashboard-frontend": () => import("@checkstack/dashboard-frontend"),
  "@checkstack/dashboards-frontend": () => import("@checkstack/dashboards-frontend"),
  "@checkstack/dependency-frontend": () => import("@checkstack/dependency-frontend"),
  "@checkstack/embed-frontend": () => import("@checkstack/embed-frontend"),
  "@checkstack/gitops-frontend": () => import("@checkstack/gitops-frontend"),
  "@checkstack/healthcheck-frontend": () => import("@checkstack/healthcheck-frontend"),
  "@checkstack/healthcheck-http-frontend": () => import("@checkstack/healthcheck-http-frontend"),
  "@checkstack/incident-frontend": () => import("@checkstack/incident-frontend"),
  "@checkstack/integration-frontend": () => import("@checkstack/integration-frontend"),
  "@checkstack/logstream-frontend": () => import("@checkstack/logstream-frontend"),
  "@checkstack/maintenance-frontend": () => import("@checkstack/maintenance-frontend"),
  "@checkstack/metricstream-frontend": () => import("@checkstack/metricstream-frontend"),
  "@checkstack/navigation-frontend": () => import("@checkstack/navigation-frontend"),
  "@checkstack/notification-frontend": () => import("@checkstack/notification-frontend"),
  "@checkstack/oncall-frontend": () => import("@checkstack/oncall-frontend"),
  "@checkstack/outbound-proxy-frontend": () => import("@checkstack/outbound-proxy-frontend"),
  "@checkstack/pluginmanager-frontend": () => import("@checkstack/pluginmanager-frontend"),
  "@checkstack/problems-frontend": () => import("@checkstack/problems-frontend"),
  "@checkstack/queue-frontend": () => import("@checkstack/queue-frontend"),
  "@checkstack/satellite-frontend": () => import("@checkstack/satellite-frontend"),
  "@checkstack/script-packages-frontend": () => import("@checkstack/script-packages-frontend"),
  "@checkstack/secrets-frontend": () => import("@checkstack/secrets-frontend"),
  "@checkstack/settings-frontend": () => import("@checkstack/settings-frontend"),
  "@checkstack/slo-frontend": () => import("@checkstack/slo-frontend"),
  "@checkstack/status-page-frontend": () => import("@checkstack/status-page-frontend"),
  "@checkstack/storage-frontend": () => import("@checkstack/storage-frontend"),
  "@checkstack/telemetry-frontend": () => import("@checkstack/telemetry-frontend"),
  "@checkstack/theme-frontend": () => import("@checkstack/theme-frontend"),
  "@checkstack/tips-frontend": () => import("@checkstack/tips-frontend"),
  "@checkstack/tracestream-frontend": () => import("@checkstack/tracestream-frontend"),
  "@checkstack/triage-frontend": () => import("@checkstack/triage-frontend"),
  "@checkstack/updates-frontend": () => import("@checkstack/updates-frontend"),
  "@checkstack/usage-reporting-frontend": () => import("@checkstack/usage-reporting-frontend"),
  "@checkstack/voice-frontend": () => import("@checkstack/voice-frontend"),
};
