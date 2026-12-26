import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata of the push health check: cron and job monitors that a job
 * calls, and that turn unhealthy when an expected call is missed.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-push",
  title: "Push health checks",
});
