import { ORPCError } from "@orpc/server";
import {
  implementContract,
  type RealUser,
  type RpcClient,
} from "@checkstack/backend-api";
import { AuthApi } from "@checkstack/auth-common";
import { notificationContract } from "@checkstack/notification-common";
import type { IdentityService } from "./identity-service";

const CLIENT_METADATA_SEGMENT = "/identity/client-metadata/";

/** Path (under the plugin's `/api/notification`) of a channel's CIMD document. */
export function clientMetadataPath({ strategyId }: { strategyId: string }): string {
  return `/api/notification${CLIENT_METADATA_SEGMENT}${encodeURIComponent(strategyId)}`;
}

/**
 * The sign-in callback (`/api/notification/identity/callback`): the outside
 * system redirects the browser here with `code` and `state`. The state is a
 * single-use, short-lived sign-in row bound to the user who started it.
 */
export function createIdentityCallbackHandler({
  identity,
  frontendBaseUrl,
  getRequestUserId,
}: {
  identity: IdentityService;
  /** Absolute origin the browser is sent back to (paths are relative). */
  frontendBaseUrl: () => string;
  getRequestUserId: (req: Request) => Promise<string | undefined>;
}): (req: Request) => Promise<Response> {
  return async (req) => {
    const url = new URL(req.url);
    if (req.method !== "GET") return new Response("Not found", { status: 404 });
    // CIMD: the client metadata document the sign-in server fetches.
    const metadataAt = url.pathname.indexOf(CLIENT_METADATA_SEGMENT);
    if (metadataAt !== -1) {
      const strategyId = decodeURIComponent(
        url.pathname.slice(metadataAt + CLIENT_METADATA_SEGMENT.length),
      );
      const document = await identity.getClientMetadataDocument({ strategyId });
      return document
        ? Response.json(document, { headers: { "Cache-Control": "max-age=300" } })
        : new Response("Not found", { status: 404 });
    }
    if (!url.pathname.endsWith("/identity/callback")) {
      return new Response("Not found", { status: 404 });
    }
    const target = await identity.completeSignIn({
      state: url.searchParams.get("state"),
      code: url.searchParams.get("code"),
      error: url.searchParams.get("error"),
      errorDescription: url.searchParams.get("error_description"),
      sessionUserId: await sessionUserOf({ req, getRequestUserId }),
    });
    return Response.redirect(`${frontendBaseUrl().replace(/\/$/, "")}${target}`, 302);
  };
}

/**
 * Handlers of the personal-identity procedures (`identityProcedures` in
 * notification-common), spread into the notification router.
 */
/** The signed-in user of a browser request, or undefined when there is none. */
async function sessionUserOf({
  req,
  getRequestUserId,
}: {
  req: Request;
  getRequestUserId: (req: Request) => Promise<string | undefined>;
}): Promise<string | undefined> {
  try {
    return await getRequestUserId(req);
  } catch {
    return undefined;
  }
}

const userIdOf = (user: unknown): string => (user as RealUser).id;

export function createIdentityHandlers({
  identity,
  rpcApi,
  enqueueSync,
}: {
  /** Absent only in stripped-down router tests. */
  identity: IdentityService | undefined;
  rpcApi: RpcClient;
  /** Queue a directory sync of one channel (runs on one pod). */
  enqueueSync: ((args: { strategyId: string }) => Promise<void>) | undefined;
}) {
  const os = implementContract(notificationContract);
  const service = (): IdentityService => {
    if (!identity) {
      throw new ORPCError("SERVICE_UNAVAILABLE", {
        message: "Personal channel identities are not available",
      });
    }
    return identity;
  };
  return {
    getMyChannelIdentities: os.getMyChannelIdentities.handler(async ({ context }) =>
      service().getMine({ userId: userIdOf(context.user) }),
    ),

    startChannelIdentityCode: os.startChannelIdentityCode.handler(
      async ({ input, context }) => {
        const userId = userIdOf(context.user);
        const user = await rpcApi.forPlugin(AuthApi).getUserById({ userId });
        return service().startCode({
          userId,
          requester: {
            name: user?.name ?? user?.email ?? "A Checkstack user",
            ...(user?.email ? { email: user.email } : {}),
          },
          strategyId: input.strategyId,
          ...(input.input === undefined ? {} : { input: input.input }),
        });
      },
    ),

    confirmChannelIdentityCode: os.confirmChannelIdentityCode.handler(
      async ({ input, context }) =>
        service().confirmCode({
          userId: userIdOf(context.user),
          strategyId: input.strategyId,
          challengeId: input.challengeId,
          code: input.code,
        }),
    ),

    respondToChannelIdentitySuggestion: os.respondToChannelIdentitySuggestion.handler(
      async ({ input, context }) =>
        service().respond({
          userId: userIdOf(context.user),
          strategyId: input.strategyId,
          response: input.response,
        }),
    ),

    startChannelIdentitySignIn: os.startChannelIdentitySignIn.handler(
      async ({ input, context }) =>
        service().startSignIn({
          userId: userIdOf(context.user),
          strategyId: input.strategyId,
          mode: "connect",
          ...(input.returnUrl ? { returnUrl: input.returnUrl } : {}),
        }),
    ),

    disconnectChannelIdentity: os.disconnectChannelIdentity.handler(
      async ({ input, context }) => {
        await service().disconnect({
          userId: userIdOf(context.user),
          strategyId: input.strategyId,
        });
      },
    ),

    getChannelIdentityAdmin: os.getChannelIdentityAdmin.handler(async ({ input }) =>
      service().getAdmin({ strategyId: input.strategyId }),
    ),

    updateChannelIdentitySettings: os.updateChannelIdentitySettings.handler(
      async ({ input }) => {
        await service().updateSettings({
          strategyId: input.strategyId,
          discovery: input.discovery,
        });
        await enqueueSync?.({ strategyId: input.strategyId });
      },
    ),

    startChannelIdentitySignInTest: os.startChannelIdentitySignInTest.handler(
      async ({ input, context }) =>
        service().startSignIn({
          userId: userIdOf(context.user),
          strategyId: input.strategyId,
          mode: "test",
          ...(input.returnUrl ? { returnUrl: input.returnUrl } : {}),
        }),
    ),

    syncChannelDirectory: os.syncChannelDirectory.handler(async ({ input }) => {
      // Validates the channel exists and has a directory before queueing.
      const admin = await service().getAdmin({ strategyId: input.strategyId });
      if (!admin.hasDirectory || !enqueueSync) return { queued: false };
      await enqueueSync({ strategyId: input.strategyId });
      return { queued: true };
    }),

    inviteToChannel: os.inviteToChannel.handler(async ({ input }) => ({
      invited: await service().invite({ strategyId: input.strategyId }),
    })),

    listChannelIdentities: os.listChannelIdentities.handler(async ({ input }) => ({
      identities: await service().listActiveIdentities({ strategyId: input.strategyId }),
    })),

    vouchChannelIdentity: os.vouchChannelIdentity.handler(async ({ input }) =>
      service().vouchIdentity({
        userId: input.userId,
        strategyId: input.strategyId,
        address: input.address,
        ...(input.matchedBy === undefined ? {} : { matchedBy: input.matchedBy }),
      }),
    ),
  };
}
