import { implementContract } from "@checkstack/backend-api";
import { pushContract } from "@checkstack/healthcheck-push-common";
import type { EndpointService } from "./endpoint-service";

/** The push-check management router (the ping endpoint is a raw HTTP handler). */
export function createPushRouter({ service }: { service: EndpointService }) {
  const os = implementContract(pushContract);

  return os.router({
    listEndpoints: os.listEndpoints.handler(async ({ input }) =>
      service.list({ configurationId: input.configId, systemId: input.systemId }),
    ),
    createEndpoint: os.createEndpoint.handler(async ({ input }) =>
      service.create({
        slice: {
          configurationId: input.configId,
          systemId: input.systemId,
          environmentId: input.environmentId,
        },
      }),
    ),
    rotateEndpoint: os.rotateEndpoint.handler(async ({ input }) =>
      service.rotate({
        slice: {
          configurationId: input.configId,
          systemId: input.systemId,
          environmentId: input.environmentId,
        },
      }),
    ),
    revokeEndpoint: os.revokeEndpoint.handler(async ({ input }) =>
      service.revoke({
        slice: {
          configurationId: input.configId,
          systemId: input.systemId,
          environmentId: input.environmentId,
        },
      }),
    ),
  });
}
