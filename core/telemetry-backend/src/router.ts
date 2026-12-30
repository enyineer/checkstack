import {
  readScopeOf,
  implementContract,
} from "@checkstack/backend-api";
import { telemetryContract } from "@checkstack/telemetry-common";
import { runSourceConfigTest } from "./config-test";
import type { TelemetryService } from "./service";

/**
 * The telemetry oRPC router. Thin: every handler passes through to
 * {@link TelemetryService}. Auth + RLAC (type / create / id /
 * listFilter) are enforced by `autoAuthMiddleware` from the contract's
 * `instanceAccess`, so handlers never re-check the source grant
 * (see `.claude/rules/rlac.md`).
 *
 * "Test connection" is split so BOTH cases are contract-declared: the fresh
 * -editor dry run (`testSourceConfig`, `type-scoped`) and the secret-reuse dry run
 * (`testExistingSource`, `idParam: "sourceId"`). Neither re-checks a grant by
 * hand; the service checks which secrets the caller may send where (see
 * `source-secret-access.ts`).
 */
export function createTelemetryRouter({
  service,
}: {
  service: TelemetryService;
}) {
  const os = implementContract(telemetryContract);

  return os.router({
    listSourceTypes: os.listSourceTypes.handler(async ({ input }) =>
      service.listSourceTypes(input),
    ),

    createSource: os.createSource.handler(async ({ input, context }) => {
      // `teamId` is consumed by the create-mode middleware (owning-team grant)
      // and must NOT reach the insert - `telemetry_sources` has no such column.
      const { teamId: _teamId, ...rest } = input;
      return service.createSource({
        input: rest,
        user: context.user,
        requestHeaders: context.requestHeaders,
      });
    }),

    updateSource: os.updateSource.handler(async ({ input, context }) =>
      service.updateSource({
        id: input.id,
        body: input.body,
        user: context.user,
        requestHeaders: context.requestHeaders,
      }),
    ),

    deleteSource: os.deleteSource.handler(async ({ input }) => {
      await service.deleteSource({ id: input.id });
    }),

    getSource: os.getSource.handler(async ({ input }) =>
      service.getSource({ id: input.id }),
    ),

    listSources: os.listSources.handler(async ({ input, context }) =>
      service.listSources({ ...input, scope: readScopeOf({ context }) }),
    ),

    listBindableStreams: os.listBindableStreams.handler(
      async ({ input, context }) =>
        service.listBindableStreams({ signal: input?.signal, user: context.user }),
    ),

    rotateWebhookSecret: os.rotateWebhookSecret.handler(async ({ input }) =>
      service.rotateWebhookSecret({ id: input.id }),
    ),

    rotatePushToken: os.rotatePushToken.handler(async ({ input }) =>
      service.rotatePushToken({ id: input.id }),
    ),

    // Fresh-editor dry run (no stored secrets): type-scoped, middleware-enforced.
    testSourceConfig: os.testSourceConfig.handler(async ({ input, context }) =>
      runSourceConfigTest({
        run: () => service.runConfigTest({ ...input, user: context.user }),
      }),
    ),

    // Secret-reuse dry run: OPERATE on `sourceId` is enforced by the `idParam`
    // instanceAccess mode (see the contract). The service refuses to send a
    // stored secret to an address it was not saved with.
    testExistingSource: os.testExistingSource.handler(async ({ input, context }) =>
      runSourceConfigTest({
        run: () => service.runConfigTest({ ...input, user: context.user }),
      }),
    ),
  });
}
