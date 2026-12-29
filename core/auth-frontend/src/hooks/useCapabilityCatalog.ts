import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";

/**
 * The capability catalog of this instance (capabilities by feature, the
 * Viewer/Responder/Editor/Admin presets and the guest presets). Needs
 * `auth.roles.read`; pass `enabled: false` for callers without it. One query
 * key, so every consumer shares a single request. Returns the gated read:
 * consumers handle its `error` state before rendering an empty catalog.
 */
export function useCapabilityCatalog({
  enabled = true,
}: { enabled?: boolean } = {}) {
  const authClient = usePluginClient(AuthApi);
  return authClient.getCapabilities.useGatedQuery({}, { enabled, keepOnError: true });
}
