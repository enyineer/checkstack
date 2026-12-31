import { corePlugin } from "@checkstack/common";
import { createHostServiceRef } from "./service-ref";
import type { RequestAuthenticator, RpcClient } from "./types";
import type { ResourceResolverRegistry } from "./resource-resolver";
import type { ContractRegistry } from "./contract-registry";
import type { PluginInstallerRegistry } from "./plugin-source";
import type { PluginArtifactStore } from "./plugin-artifact-store";
import type { WebSocketRouteRegistry } from "./ws-registry";
import type { ReadinessRegistry } from "./readiness-registry";
import type { PluginIntrospection } from "./plugin-introspection";
import type { HostEventBus } from "./event-bus-types";

/**
 * Privileged services, available to the platform plugins that ship with the
 * host and refused to a runtime-installed plugin. Import them from
 * `@checkstack/backend-api/host`; they are not part of the plugin-facing
 * `coreServices`, because each one lets its holder act beyond one plugin's own
 * data (see every member's note).
 *
 * The host enforces the scope at resolution time (`ServiceRef.scope ===
 * "host"`), and `scripts/check-host-imports.ts` keeps domain plugins from
 * importing this entry point at all.
 */
export const hostServices = {
  /**
   * The unbound event bus behind every plugin's `coreServices.eventBus`. It
   * subscribes on behalf of a named plugin; a plugin uses `coreServices.eventBus`
   * (bound to itself, tracked for uninstall) instead.
   */
  eventBus: createHostServiceRef<HostEventBus>({ plugin: corePlugin, id: "hostEventBus" }),
  /**
   * Cross-plugin resource name/search registry. Owning plugins register a
   * resolver through `env.registerResource(...).provide({ resolver })`; the auth
   * backend reads it to render team grants by name and to power the grant
   * picker, the navigation plugin to name starred items.
   */
  resourceResolverRegistry: createHostServiceRef<ResourceResolverRegistry>({ plugin: corePlugin, id: "resourceResolverRegistry" }),
  /**
   * Live, read-only view of every plugin's contract router, with change
   * notifications for runtime plugin install/removal.
   */
  contractRegistry: createHostServiceRef<ContractRegistry>({ plugin: corePlugin, id: "contractRegistry" }),
  /**
   * Per-source installer registry used by the runtime plugin system. Indexed
   * by `PluginSource["type"]`. Installing code is the host's job.
   */
  pluginInstallerRegistry: createHostServiceRef<PluginInstallerRegistry>({ plugin: corePlugin, id: "pluginInstallerRegistry" }),
  /**
   * Persistent tarball store backing fresh-instance bootstrap and
   * cross-instance artifact sharing.
   */
  pluginArtifactStore: createHostServiceRef<PluginArtifactStore>({ plugin: corePlugin, id: "pluginArtifactStore" }),
  /**
   * Factory for an RPC client that authenticates as a specific APPLICATION
   * (service account), not as the trusted service. The returned client mints a
   * short-lived, backend-signed app-principal token; the live router resolves
   * it to an `application` principal subject to the FULL access-rule and
   * team-scope enforcement (never the service short-circuit). Used by the
   * automation dispatch engine to run an automation as its configured `runAs`.
   *
   * The authority to bind a given application is gated separately when the
   * automation is saved.
   */
  rpcClientAs:
    createHostServiceRef<
      (args: { applicationId: string }) => Promise<RpcClient>
    >({ plugin: corePlugin, id: "rpcClientAs" }),
  /**
   * Factory for an RPC client that authenticates as a specific USER, resolved
   * live (current roles, access rules and team grants) on every request. For
   * trusted infrastructure that has already verified who a person is out of
   * band, e.g. a signed chat-platform button click mapped to a linked user:
   * the call then runs through the SAME access-rule and team-scope enforcement
   * as if the user had made it in the UI. Never use it with an unverified
   * user id: whoever can name a user id through this factory acts as them.
   */
  rpcClientAsUser: createHostServiceRef<
    (args: { userId: string }) => Promise<RpcClient>
  >({ plugin: corePlugin, id: "rpcClientAsUser" }),
  /** WebSocket route registry served by the host's HTTP server. */
  wsRegistry: createHostServiceRef<WebSocketRouteRegistry>({ plugin: corePlugin, id: "wsRegistry" }),
  /**
   * The host's `/.checkstack/ready` probe registry. A plugin contributes a probe through
   * `env.registerReadinessCheck`, which namespaces and unregisters it; only the
   * host composition root holds the registry itself.
   */
  readinessRegistry: createHostServiceRef<ReadinessRegistry>({ plugin: corePlugin, id: "readinessRegistry" }),
  /**
   * Introspection of the loaded plugin set: every access rule, capability and
   * team-scopable resource kind the loaded plugins registered. The auth
   * plugin builds roles, presets and the teams admin UI from it.
   */
  pluginIntrospection: createHostServiceRef<PluginIntrospection>({ plugin: corePlugin, id: "pluginIntrospection" }),
  /**
   * The request authenticator the auth plugin publishes for the host's
   * session handling (better-auth sessions, API keys, personal access tokens).
   */
  requestAuthenticator: createHostServiceRef<RequestAuthenticator>({ plugin: corePlugin, id: "requestAuthenticator" }),
};
