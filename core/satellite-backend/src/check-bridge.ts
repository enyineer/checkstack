import { createOwnedRegistry } from "@checkstack/backend-api";
import type {
  ResultMessage,
  SatelliteAssignment,
} from "@checkstack/satellite-common";
import { type SatelliteAssignedCheck, type SatelliteCheckBridge, type SatelliteCheckBridgeRegistry, type SatelliteConfigSecrets, type SatelliteTestRunInput } from "@checkstack/satellite-backend-api/host";

const BRIDGE_SLOT = "checkBridge";

/**
 * The platform side of the check bridge: holds the contributed bridge
 * (load-order independent: the bridge is only used once a satellite is
 * connected) and relays assignment changes to a pusher bound in
 * `afterPluginsReady`.
 *
 * It is NOT the handle contributors get (see {@link forOwner}) and does not
 * implement {@link SatelliteCheckBridge}: with no bridge installed (no
 * health-check plugin) every call degrades the same way - a satellite is given
 * nothing to run, a stray result is dropped and no secrets resolve - so the
 * channel never throws into the WebSocket handler for a plugin that is simply
 * absent.
 */
export class SatelliteCheckBridgeHost {
  /**
   * The ONE bridge slot. A second contribution throws, naming both plugins;
   * the bridge leaves with its owner.
   */
  private readonly bridges = createOwnedRegistry<
    SatelliteCheckBridge & { id: string }
  >({
    name: "satellite.checkBridge",
    // A singleton slot, not a persisted id.
    idMode: "global", notNamespaced: "one slot",
  });
  private pushAssignments: (() => Promise<void>) | undefined;
  private testRunner:
    | ((input: SatelliteTestRunInput) => Promise<ResultMessage>)
    | undefined;

  /** The contributed bridge, when its plugin is installed. */
  private get bridge(): SatelliteCheckBridge | undefined {
    return this.bridges.get(BRIDGE_SLOT);
  }

  /** The extension-point handle bound to the contributing plugin. */
  forOwner({ pluginId }: { pluginId: string }): SatelliteCheckBridgeRegistry {
    return {
      register: (bridge) => {
        this.bridges.register({
          owner: { pluginId },
          definition: {
            id: BRIDGE_SLOT,
            getAssignmentsForSatellite: (input) =>
              bridge.getAssignmentsForSatellite(input),
            getAssignedCheck: (input) => bridge.getAssignedCheck(input),
            ingestResult: (input) => bridge.ingestResult(input),
            resolveConfigSecrets: (input) => bridge.resolveConfigSecrets(input),
          },
        });
      },
      notifyAssignmentsChanged: () => this.notifyAssignmentsChanged(),
      runTest: (input) => this.runTest(input),
    };
  }

  bindAssignmentPusher(pusher: () => Promise<void>): void {
    this.pushAssignments = pusher;
  }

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

  /** No bridge installed: a satellite simply has nothing to run. */
  async getAssignmentsForSatellite(input: {
    satelliteId: string;
  }): Promise<SatelliteAssignment[]> {
    return this.bridge ? this.bridge.getAssignmentsForSatellite(input) : [];
  }

  /** No bridge installed: nothing is assigned. */
  async getAssignedCheck(input: {
    satelliteId: string;
    configId: string;
  }): Promise<SatelliteAssignedCheck | undefined> {
    return this.bridge?.getAssignedCheck(input);
  }

  /** No bridge installed: no assignment exists, so a stray result is dropped. */
  async ingestResult(input: {
    satelliteId: string;
    sourceLabel: string;
    result: ResultMessage;
  }): Promise<void> {
    await this.bridge?.ingestResult(input);
  }

  /** No bridge installed: there are no assignments, so there are no secrets. */
  async resolveConfigSecrets(input: {
    satelliteId: string;
    configId: string;
  }): Promise<SatelliteConfigSecrets> {
    return this.bridge
      ? this.bridge.resolveConfigSecrets(input)
      : { strategy: {}, collectors: {} };
  }
}
