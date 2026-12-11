import { createExtensionPoint } from "@checkstack/backend-api";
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

/**
 * The health-check side of the satellite channel, supplied by the plugin that
 * owns health checks.
 *
 * satellite-backend OWNS this contract; the OWNING DOMAIN plugin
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

/** The surface the owning plugin uses to contribute to the satellite channel. */
export interface SatelliteCheckBridgeRegistry {
  register(bridge: SatelliteCheckBridge): void;
  /**
   * Ask the core to push the fresh assignment list to every satellite connected
   * to THIS pod. Call it whenever the set of assignments changed.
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
 * ingests their results.
 */
export const satelliteCheckBridgeExtensionPoint =
  createExtensionPoint<SatelliteCheckBridgeRegistry>("satellite.checkBridge");

/**
 * Concrete registry: holds the contributed bridge (load-order independent: the
 * bridge is only used once a satellite is connected) and relays assignment
 * changes to a pusher bound in `afterPluginsReady`.
 */
export class SatelliteCheckBridgeRegistryImpl
  implements SatelliteCheckBridgeRegistry, SatelliteCheckBridge
{
  private bridge: SatelliteCheckBridge | undefined;
  private pushAssignments: (() => Promise<void>) | undefined;

  register(bridge: SatelliteCheckBridge): void {
    this.bridge = bridge;
  }

  bindAssignmentPusher(pusher: () => Promise<void>): void {
    this.pushAssignments = pusher;
  }

  private testRunner:
    | ((input: SatelliteTestRunInput) => Promise<ResultMessage>)
    | undefined;

  bindTestRunner(
    runner: (input: SatelliteTestRunInput) => Promise<ResultMessage>,
  ): void {
    this.testRunner = runner;
  }

  async runTest(input: SatelliteTestRunInput): Promise<ResultMessage> {
    if (!this.testRunner) {
      throw new Error("Satellite test runs are not available yet; try again.");
    }
    return this.testRunner(input);
  }

  async notifyAssignmentsChanged(): Promise<void> {
    await this.pushAssignments?.();
  }

  /** No health-check plugin installed: a satellite simply has nothing to run. */
  async getAssignmentsForSatellite(input: {
    satelliteId: string;
  }): Promise<SatelliteAssignment[]> {
    return this.bridge ? this.bridge.getAssignmentsForSatellite(input) : [];
  }

  async ingestResult(input: {
    satelliteId: string;
    sourceLabel: string;
    result: ResultMessage;
  }): Promise<void> {
    await this.requireBridge().ingestResult(input);
  }

  async resolveConfigSecrets(input: {
    satelliteId: string;
    configId: string;
  }): Promise<SatelliteConfigSecrets> {
    return this.requireBridge().resolveConfigSecrets(input);
  }

  private requireBridge(): SatelliteCheckBridge {
    if (!this.bridge) {
      throw new Error(
        "No health-check bridge registered with satellite-backend",
      );
    }
    return this.bridge;
  }
}
