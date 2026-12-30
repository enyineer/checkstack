import { pluginMetadata } from "@checkstack/auth-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type { AuthStrategy } from "./strategy";
import type { LinkCodeChannelExtensionPoint } from "./link-code";
import type { ApplicationUsageExtensionPoint } from "./application-usage";

export * from "./strategy";
export * from "./strategy-test";
export * from "./application-usage";
export * from "./link-code";
export * from "./link-flow";
export * from "./oauth-urls";
export {
  CLIENT_IP_HEADER,
  clientIpForLimits,
  resolveClientIp,
  trustedProxyHopsFromEnv,
} from "./client-ip";
export * from "./auth-error-redirect";
export * from "./sign-in-origin";

export interface AuthStrategyExtensionPoint {
  register<TConfig>(strategy: AuthStrategy<TConfig>): void;
}

/**
 * Contribute a sign-in method (email and password, an OAuth / OIDC provider,
 * LDAP, SAML, a custom protocol). Register it from the plugin's `init`; the
 * registration is buffered, so load order does not matter. A strategy plugin
 * depends on this package only, never on `@checkstack/auth-backend`.
 */
export const authStrategyExtensionPoint =
createExtensionPoint<AuthStrategyExtensionPoint>({
    plugin: pluginMetadata,
    id: "strategy",
    contributions: { register: { ids: "legacy", boundedConfigs: ["config"], startsEmptyConfigs: ["config"] } },
    description: "Contribute a sign-in method (email and password, an OAuth / OIDC provider, LDAP, SAML, a custom protocol).",
    since: "1.0.0",
  });

/**
 * Contribute the "deliver a link code to a user's confirmed channel"
 * implementation (notification-backend does).
 */
export const linkCodeChannelExtensionPoint =
  createExtensionPoint<LinkCodeChannelExtensionPoint>({
    plugin: pluginMetadata,
    id: "linkCodeChannel",
    contributions: { register: { ids: "local" } },
    description: "Contribute the \"deliver a link code to a user's confirmed channel\" implementation (notification-backend does).",
    since: "1.0.0",
  });

/** Report what runs as an API application, so it is shown before one is deleted. */
export const applicationUsageExtensionPoint =
  createExtensionPoint<ApplicationUsageExtensionPoint>({
    plugin: pluginMetadata,
    id: "applicationUsage",
    contributions: { register: { ids: "given" } },
    description:
      "Report what runs as an API application, so it is shown before one is deleted.",
    since: "1.0.0",
  });
