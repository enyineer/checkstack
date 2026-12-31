import { pluginMetadata } from "@checkstack/satellite-common";
import { createSingleOwnerExtensionPoint } from "@checkstack/backend-api";
import type {
  ResultMessage,
  SatelliteAssignment,
  TestRunMessage,
} from "@checkstack/satellite-common";

/** One ad-hoc test run on a satellite ("Test now"). */
export interface SatelliteTestRunInput {
  satelliteId: string;
  message: Omit<TestRunMessage, "type" | "correlationId">;
  timeoutMs: number;
}

/** Config secrets resolved for one satellite assignment. */
export interface SatelliteConfigSecrets {
  strategy: Record<string, string>;
  collectors: Record<string, Record<string, string>>;
}

/** What one assigned check runs, as stored: secrets are markers, not values. */
export type SatelliteAssignedCheck = Pick<
  SatelliteAssignment,
  "configId" | "strategyId" | "config" | "collectors"
>;

/**
 * The health-check side of the satellite channel, supplied by the plugin that
 * owns health checks.
 *
 * the satellite plugin OWNS this contract; the OWNING DOMAIN plugin
 * (healthcheck-backend) SUPPLIES the implementation by registering against
 * {@link satelliteCheckBridgeExtensionPoint}. This inverts the dependency so
 * the satellite platform never imports a health-check package (see
 * dependencies.md): it asks the bridge for a satellite's assignments, hands it
 * the results a satellite reports, and asks it to resolve the secrets of an
 * assignment, without knowing how any of that is stored.
 */
export interface SatelliteCheckBridge {
  /** The full set of check assignments a satellite must execute. */
  getAssignmentsForSatellite(input: {
    satelliteId: string;
  }): Promise<SatelliteAssignment[]>;
  /**
   * One check, only when the satellite is assigned to run it now. Asked for
   * every secret a run needs, so it must stay a cheap, targeted read.
   */
  getAssignedCheck(input: {
    satelliteId: string;
    configId: string;
  }): Promise<SatelliteAssignedCheck | undefined>;
  /** Ingest one result a satellite executed (same post-run path as a local run). */
  ingestResult(input: {
    satelliteId: string;
    sourceLabel: string;
    result: ResultMessage;
  }): Promise<void>;
  /**
   * Resolve the config secrets of one of the satellite's OWN assignments
   * just-in-time. Values are returned over the authenticated channel per
   * request and never persisted.
   */
  resolveConfigSecrets(input: {
    satelliteId: string;
    configId: string;
  }): Promise<SatelliteConfigSecrets>;
}

/**
 * The HANDLE the plugin that owns health checks gets from
 * {@link satelliteCheckBridgeExtensionPoint}: it contributes its bridge, tells
 * the platform when assignments changed and asks for ad-hoc test runs. It is
 * bound to the contributing plugin and carries nothing of the host behind it.
 */
export interface SatelliteCheckBridgeRegistry {
  register(bridge: SatelliteCheckBridge): void;
  /**
   * Ask the core to push the fresh assignment list to every satellite connected
   * to THIS pod. Call it on every pod whenever anything in an assignment
   * changed: which checks run, what is in them, or the system and environment
   * data they carry. Satellites whose list came out the same get nothing.
   */
  notifyAssignmentsChanged(): Promise<void>;
  /**
   * Run one assignment ONCE on a satellite and return its RAW result, without
   * persisting anything. Works from any pod: the request is routed to the pod
   * holding the satellite's socket. Throws when the satellite does not answer
   * within `timeoutMs` or answers with an error.
   */
  runTest(input: SatelliteTestRunInput): Promise<ResultMessage>;
}

/**
 * Supply the bridge that hands health-check assignments to satellites and
 * ingests their results. SINGLE-OWNER: exactly one plugin may contribute it; a
 * second contributor fails its plugin's boot naming both plugins.
 */
export const satelliteCheckBridgeExtensionPoint =
  createSingleOwnerExtensionPoint<SatelliteCheckBridgeRegistry>({
    plugin: pluginMetadata,
    id: "checkBridge",
    contributions: { register: "call", notifyAssignmentsChanged: "call", runTest: "call" },
    description:
      "Supply the one bridge that hands check assignments to satellites, ingests the results they report and resolves their config secrets.",
    since: "1.0.0",
  });

