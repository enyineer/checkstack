import {
  KNOWN_BACKEND_IDS,
  RUNTIME_ARCH_VALUES,
  RUNTIME_OS_VALUES,
  VERSION_PATTERN,
  type DeploymentKind,
  type RuntimeArch,
  type RuntimeOs,
} from "@checkstack/usage-reporting-common";
import { pluginIdFromPackageName } from "./first-party";

/** The anonymous, basic-level facts about this installation. */
export interface BasicFacts {
  version: string;
  deployment: DeploymentKind;
  runtime: { bun: string; os: RuntimeOs; arch: RuntimeArch };
  infrastructure: Record<string, string>;
  /** First-party BACKEND package names (listed in the report). */
  firstPartyPlugins: string[];
  /**
   * Ids of every first-party plugin, backend and frontend halves alike. Used
   * only to decide which ids may appear in the report; never sent itself.
   */
  firstPartyPluginIds: string[];
  thirdPartyPluginCount: number;
}

/**
 * Kubernetes sets `KUBERNETES_SERVICE_HOST` in every pod; `/.dockerenv` exists
 * in a Docker container. Kubernetes wins (a pod also has `/.dockerenv` on some
 * runtimes).
 */
export function detectDeployment({
  env,
  dockerEnvExists,
}: {
  env: Record<string, string | undefined>;
  dockerEnvExists: boolean;
}): DeploymentKind {
  if (env.KUBERNETES_SERVICE_HOST) return "kubernetes";
  if (dockerEnvExists) return "docker";
  return "other";
}

/**
 * A queue or cache backend id if it is one of the built-in ones, else `other`:
 * an installed backend's id could name the organization that wrote it.
 */
export function knownBackendId({
  kind,
  id,
}: {
  kind: keyof typeof KNOWN_BACKEND_IDS;
  id: string;
}): string {
  const known: readonly string[] = KNOWN_BACKEND_IDS[kind];
  return known.includes(id) ? id : "other";
}

/** `value` if it is in the closed `allowed` list, else `unknown`. */
export function closedValue<const T extends string>({
  value,
  allowed,
}: {
  value: string;
  allowed: readonly T[];
}): T | "unknown" {
  const found = allowed.find((candidate) => candidate === value);
  return found ?? "unknown";
}

export const sanitizeOs = ({ os }: { os: string }): RuntimeOs =>
  closedValue({ value: os, allowed: RUNTIME_OS_VALUES });
export const sanitizeArch = ({ arch }: { arch: string }): RuntimeArch =>
  closedValue({ value: arch, allowed: RUNTIME_ARCH_VALUES });
/** A version string as the schema accepts it, else `unknown`. */
export const sanitizeVersion = ({ version }: { version: string }): string =>
  VERSION_PATTERN.test(version) ? version : "unknown";

/**
 * Split loaded plugin packages into the first-party backend names to list, the
 * third-party backend COUNT, and the ids of every first-party plugin (both
 * halves) that may appear in counter keys and route ids.
 */
export function splitPlugins({
  plugins,
}: {
  plugins: ReadonlyArray<{
    name: string;
    firstParty: boolean;
    type?: "backend" | "frontend";
  }>;
}): { firstParty: string[]; firstPartyIds: string[]; thirdPartyCount: number } {
  const firstParty = new Set<string>();
  const firstPartyIds = new Set<string>();
  let thirdPartyCount = 0;
  for (const plugin of plugins) {
    const isBackend = plugin.type !== "frontend";
    if (plugin.firstParty) {
      const id = pluginIdFromPackageName({ name: plugin.name });
      if (id !== undefined) firstPartyIds.add(id);
      if (isBackend) firstParty.add(plugin.name);
    } else if (isBackend) {
      thirdPartyCount += 1;
    }
  }
  return {
    firstParty: [...firstParty].toSorted(),
    firstPartyIds: [...firstPartyIds].toSorted(),
    thirdPartyCount,
  };
}
