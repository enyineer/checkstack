import { ORPCError } from "@orpc/server";
import { implementContract, type ContractRouter } from "@checkstack/backend-api";
import { updatesContract, type UpgradeSummary } from "@checkstack/updates-common";
import type { UpdatesService } from "./service";

const os = implementContract(updatesContract);

/**
 * The updates router. `getStatus` and `checkNow` are implemented here; the
 * update-check and outbound-proxy get/update procedures are implemented by
 * `env.registerSettings`.
 */
export function createUpdatesRouter({
  service,
  getUpgradeSummary,
}: {
  service: UpdatesService;
  getUpgradeSummary: () => Promise<UpgradeSummary>;
}): Omit<
  ContractRouter<typeof updatesContract>,
  | "getUpdatesSettings"
  | "updateUpdatesSettings"
  | "getOutboundProxySettings"
  | "updateOutboundProxySettings"
> {
  return os.router({
    getStatus: os.getStatus.handler(() => service.getStatus()),

    getUpgradeSummary: os.getUpgradeSummary.handler(() => getUpgradeSummary()),

    checkNow: os.checkNow.handler(async () => {
      const outcome = await service.checkNow();
      if (!outcome.ok) {
        throw new ORPCError("CONFLICT", {
          message:
            "The update check is turned off by the server configuration (CHECKSTACK_UPDATE_CHECK=off) and cannot be run here.",
        });
      }
      return outcome.result;
    }),
  });
}
