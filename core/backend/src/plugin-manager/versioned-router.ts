import { pluginError } from "@checkstack/common/host";
import type { AnyContractRouter } from "@orpc/contract";
import { assertRouterGuarded } from "@checkstack/backend-api/host";
import type { PluginMetadata } from "@checkstack/common";
import { resolveApiVersion } from "@checkstack/common/host";
import { apiRouterKey, parseApiRouterKey } from "@checkstack/common/host";
import { ObservableContractMap } from "../services/contract-registry";
import type { LegacyApi } from "@checkstack/backend-api";
import { clearPluginLegacyApi, setPluginLegacyApi } from "./legacy-api-dispatch";
import {
  clearPluginSettings,
  markPluginRouted,
  settingsRouterFor,
} from "./settings-registry";

/**
 * Register a plugin's router + contract for one contract version.
 *
 * The three router-registration paths (plugin loader, single-plugin register,
 * the scoped `rpc` core service) all funnel through here so versioning is wired
 * in exactly one place: a plugin never touches version plumbing. The version
 * defaults to the plugin's declared `apiVersion` (default 1); a plugin serving
 * several versions side by side registers one router per version with an
 * explicit `version`.
 */
export function registerVersionedRouter({
  routers,
  contracts,
  metadata,
  router,
  contract,
  version,
  legacyApi,
}: {
  routers: Map<string, unknown>;
  contracts: Map<string, unknown>;
  metadata: Pick<PluginMetadata, "pluginId" | "apiVersion">;
  router: unknown;
  contract: unknown;
  version?: number;
  legacyApi?: LegacyApi;
}): number {
  if (legacyApi) setPluginLegacyApi({ pluginId: metadata.pluginId, legacyApi });
  const resolved = version ?? resolveApiVersion({ metadata });
  if (!Number.isInteger(resolved) || resolved < 1) {
    throw pluginError({ code: "CSP412", message: `Invalid API version ${String(resolved)} for plugin '${metadata.pluginId}'` });
  }
  assertRouterGuarded({ pluginId: metadata.pluginId, router });
  const key = apiRouterKey({ pluginId: metadata.pluginId, version: resolved });
  if (routers.has(key)) {
    throw pluginError({
      code: "CSP411",
      message:
        `Plugin '${metadata.pluginId}' registered a second router for API version ${resolved}. ` +
        `Register one router per version: merge the two, or pass another \`version\`.`,
    });
  }
  // The procedures `defineSettings` emitted are implemented by the host
  // (`env.registerSettings`); merge them into the plugin's own router.
  const settingsFragment = settingsRouterFor({ pluginId: metadata.pluginId });
  markPluginRouted({ pluginId: metadata.pluginId });
  const merged =
    Object.keys(settingsFragment).length > 0
      ? { ...(router as Record<string, unknown>), ...settingsFragment }
      : router;
  routers.set(key, merged);
  if (contracts instanceof ObservableContractMap) {
    contracts.setVersion({
      pluginId: metadata.pluginId,
      version: resolved,
      contract: contract as AnyContractRouter,
    });
  } else {
    contracts.set(metadata.pluginId, contract);
  }
  return resolved;
}

/** Remove every version of a plugin's router (and contract) on deregistration. */
export function deregisterVersionedRouters({
  routers,
  contracts,
  pluginId,
}: {
  routers: Map<string, unknown>;
  contracts: Map<string, unknown>;
  pluginId: string;
}): void {
  for (const key of routers.keys()) {
    if (parseApiRouterKey({ key }).pluginId === pluginId) routers.delete(key);
  }
  clearPluginSettings({ pluginId });
  clearPluginLegacyApi({ pluginId });
  if (contracts instanceof ObservableContractMap) {
    contracts.deleteAllVersions({ pluginId });
  } else {
    contracts.delete(pluginId);
  }
}

/**
 * Group registered routers by version: `version -> { pluginId -> router }`.
 * Version 1 holds the permanent unversioned alias.
 */
export function groupRoutersByVersion({
  routers,
}: {
  routers: Map<string, unknown>;
}): Map<number, Record<string, unknown>> {
  const byVersion = new Map<number, Record<string, unknown>>();
  for (const [key, router] of routers) {
    const { pluginId, version } = parseApiRouterKey({ key });
    const bucket = byVersion.get(version) ?? {};
    bucket[pluginId] = router;
    byVersion.set(version, bucket);
  }
  return byVersion;
}

/** The router a plugin serves for one version, plus every version it serves. */
export function lookupVersionedRouter({
  routers,
  pluginId,
  version,
}: {
  routers: Map<string, unknown>;
  pluginId: string;
  version: number;
}): { router: unknown; availableVersions: number[] } {
  const availableVersions: number[] = [];
  for (const key of routers.keys()) {
    const parsed = parseApiRouterKey({ key });
    if (parsed.pluginId === pluginId) availableVersions.push(parsed.version);
  }
  availableVersions.sort((a, b) => a - b);
  return {
    router: routers.get(apiRouterKey({ pluginId, version })),
    availableVersions,
  };
}

/**
 * Strip the `/v<N>` segment from a versioned request so the shared oRPC /
 * OpenAPI handlers (which resolve `/<prefix>/<pluginId>/<procedure>`) serve it
 * unchanged. Unversioned requests are returned as-is. The version only selects
 * WHICH router answers; procedure paths never carry it.
 */
export function stripVersionSegment({
  request,
  pluginId,
  version,
  versioned,
}: {
  request: Request;
  pluginId: string;
  version: number;
  versioned: boolean;
}): Request {
  if (!versioned) return request;
  const url = new URL(request.url);
  const segment = `/${pluginId}/v${version}`;
  const index = url.pathname.indexOf(segment);
  if (index === -1) return request;
  url.pathname =
    url.pathname.slice(0, index) +
    `/${pluginId}` +
    url.pathname.slice(index + segment.length);
  return new Request(url, request);
}

/** `{ error, code }` body for a request addressed to a version a plugin does not serve. */
export function unknownVersionBody({
  pluginId,
  version,
  availableVersions,
}: {
  pluginId: string;
  version: number;
  availableVersions: number[];
}): { error: string; code: "UNKNOWN_API_VERSION" } {
  const available =
    availableVersions.length > 0
      ? `Available versions: ${availableVersions.map((v) => `v${v}`).join(", ")}.`
      : "The plugin serves no API versions.";
  return {
    error: `Plugin '${pluginId}' does not serve API version v${version}. ${available}`,
    code: "UNKNOWN_API_VERSION",
  };
}
