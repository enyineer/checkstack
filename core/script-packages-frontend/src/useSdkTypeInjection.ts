import React from "react";
import { fetchApiRef, useApi } from "@checkstack/frontend-api";
import type { AcquiredTypeFile } from "@checkstack/ui";
import {
  buildSdkTypesPath,
  pluginMetadata,
  SdkTypesResponseSchema,
} from "@checkstack/script-packages-common";
import { SDK_RELEASE_VERSION } from "@checkstack/sdk/version";

/**
 * Fetch the running release's `@checkstack/sdk` editor bundle (the ambient
 * `.d.ts` for the script-authoring helpers + typed client) so the in-app
 * editor resolves `import { defineHealthCheck } from "@checkstack/sdk/healthcheck"`
 * with real types - never a hand-rolled ambient string that drifts from the
 * published package.
 *
 * Version-keyed + cacheable (mirrors `useScriptPackageTypeAcquisition`): the
 * route is `GET /api/script-packages/sdk-types/:releaseVersion`, served with
 * `Cache-Control: private, max-age=..., immutable`. `SDK_RELEASE_VERSION` is
 * stamped into the frontend bundle at build time and equals the release the
 * backend serves (frontend + backend ship together). The version doubles as
 * the `sdkTypesResetKey` so a deployment upgrade refreshes the SDK libs.
 *
 * If the backend's running version differs (e.g. a tab open across a rolling
 * deploy) the route returns 409 and the hook yields no files that round; a
 * frontend redeploy carries the new stamped version and the editor remounts.
 *
 * Returns `sdkTypes: undefined` until the fetch resolves so the editor simply
 * doesn't mount the SDK libs before they're available.
 */
/**
 * In-flight and loaded bundles by URL, shared by every editor on the page.
 * The bundle is immutable per release version, so one fetch per tab is
 * enough; every mounted editor (the health-check editor mounts several) used
 * to fetch it again (final UX critique M13). A failed fetch is forgotten so
 * the next mount retries.
 *
 * @perCopy a fetch cache.
 */
const sdkTypesByPath = new Map<string, Promise<AcquiredTypeFile[]>>();

/** Fetch (or join the fetch of) the SDK types bundle at `path`. */
export function loadSdkTypesOnce({
  path,
  fetchJson,
}: {
  path: string;
  fetchJson: (path: string) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;
}): Promise<AcquiredTypeFile[]> {
  const existing = sdkTypesByPath.get(path);
  if (existing) return existing;
  const loading = (async () => {
    const response = await fetchJson(path);
    // 409 stale-version or any error: no SDK types this round. A redeploy
    // bumps the stamped version (a new path).
    if (!response.ok) throw new Error(`SDK types: HTTP error`);
    const parsed = SdkTypesResponseSchema.safeParse(await response.json());
    return parsed.success ? parsed.data.files : [];
  })();
  sdkTypesByPath.set(path, loading);
  loading.catch(() => sdkTypesByPath.delete(path));
  return loading;
}

/** Test hook: forget the shared bundles. */
export function resetSdkTypesCache(): void {
  sdkTypesByPath.clear();
}

export function useSdkTypeInjection(): {
  sdkTypes: AcquiredTypeFile[] | undefined;
  sdkTypesResetKey: string;
} {
  const fetchApi = useApi(fetchApiRef);
  const [sdkTypes, setSdkTypes] = React.useState<AcquiredTypeFile[]>();

  const pluginFetch = React.useMemo(
    () => fetchApi.forPlugin(pluginMetadata.pluginId),
    [fetchApi],
  );

  React.useEffect(() => {
    let cancelled = false;
    const path = buildSdkTypesPath({ releaseVersion: SDK_RELEASE_VERSION });
    loadSdkTypesOnce({ path, fetchJson: (url) => pluginFetch.fetch(url) }).then(
      (files) => {
        if (!cancelled) setSdkTypes(files);
      },
      () => {
        if (!cancelled) setSdkTypes([]);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [pluginFetch]);

  return { sdkTypes, sdkTypesResetKey: SDK_RELEASE_VERSION };
}
