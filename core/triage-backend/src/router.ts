import { implement, ORPCError } from "@orpc/server";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  type AuthUser,
  type RealUser,
  type RpcContext,
} from "@checkstack/backend-api";
import { triageContract } from "@checkstack/triage-common";
import {
  resolveClientIp,
  trustedProxyHopsFromEnv,
} from "@checkstack/auth-backend";
import type { HomePreferencesStore } from "./home-preferences-store";
import { TriageInputError, type TriageService } from "./service";
import {
  WallLinkLimitError,
  authorizeWallLinkScope,
  probeClientHash,
  readWallLinkSnapshot,
  type WallLinkCreatorView,
  type WallLinkProbeStore,
  type WallLinkStore,
} from "./wall-links";

function principalOf(context: RpcContext): AuthUser {
  const user = context.user;
  if (!user) throw new ORPCError("UNAUTHORIZED");
  return user;
}

function realUserOf(context: RpcContext): RealUser {
  const user = context.user;
  if (!user || user.type !== "user") throw new ORPCError("UNAUTHORIZED");
  return user;
}

async function asBadRequest<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof TriageInputError) {
      throw new ORPCError("BAD_REQUEST", { message: error.message });
    }
    throw error;
  }
}

/**
 * Triage router. Global rules are enforced by `autoAuthMiddleware` from the
 * contract; acknowledge's per-system MANAGE check is the contract's
 * `parentScope`; the per-source issue gate is applied inside the service
 * (`gateSources`, pinned by `gate.test.ts`).
 */
export function createTriageRouter({
  service,
  wallLinks,
  probes,
  resolveCreatorView,
  homePreferences,
  now = () => new Date(),
}: {
  service: TriageService;
  wallLinks: WallLinkStore;
  /** Per-client counter of `unavailable` answers on the public endpoint. */
  probes: WallLinkProbeStore;
  /** What a link's creator can see now (re-checked on every public read). */
  resolveCreatorView: (args: { userId: string }) => Promise<WallLinkCreatorView>;
  /** Per-user Home view / scope (a user only reaches their own row). */
  homePreferences: HomePreferencesStore;
  now?: () => Date;
}) {
  const trustedProxyHops = trustedProxyHopsFromEnv();
  const os = implement(triageContract)
    .$context<RpcContext>()
    .use(correlationMiddleware)
    .use(autoAuthMiddleware);

  return os.router({
    getIssues: os.getIssues.handler(({ input, context }) =>
      service.getIssues({ principal: principalOf(context), input }),
    ),

    getIssueCount: os.getIssueCount.handler(({ input, context }) =>
      service.getIssueCount({
        principal: principalOf(context),
        scope: input.scope,
      }),
    ),

    acknowledgeSystem: os.acknowledgeSystem.handler(
      async ({ input, context }) => {
        const user = realUserOf(context);
        const acknowledgement = await service.acknowledge({
          userId: user.id,
          userName: user.name ?? user.email ?? user.id,
          systemId: input.systemId,
          note: input.note?.trim() || null,
        });
        return { acknowledgement };
      },
    ),

    unacknowledgeSystem: os.unacknowledgeSystem.handler(async ({ input }) => {
      await service.unacknowledge({ systemId: input.systemId });
      return { ok: true as const };
    }),

    snoozeSystem: os.snoozeSystem.handler(({ input, context }) =>
      asBadRequest(() =>
        service.snooze({
          userId: realUserOf(context).id,
          systemId: input.systemId,
          until: new Date(input.until),
        }),
      ),
    ),

    unsnoozeSystem: os.unsnoozeSystem.handler(async ({ input, context }) => {
      await service.unsnooze({
        userId: realUserOf(context).id,
        systemId: input.systemId,
      });
      return { ok: true as const };
    }),

    getHomePreferences: os.getHomePreferences.handler(({ context }) =>
      homePreferences.get({ userId: realUserOf(context).id }),
    ),

    setHomePreferences: os.setHomePreferences.handler(({ input, context }) =>
      homePreferences.update({
        userId: realUserOf(context).id,
        changes: input,
        now: now(),
      }),
    ),

    getMyTasks: os.getMyTasks.handler(({ context }) =>
      service.getMyTasks({ principal: principalOf(context) }),
    ),

    getWall: os.getWall.handler(({ input, context }) =>
      service.getWall({ principal: principalOf(context), input }),
    ),

    // ─── Wall links: handler-enforced authz (wall-links.test.ts) ───────────

    createWallLink: os.createWallLink.handler(async ({ input, context }) => {
      const user = realUserOf(context);
      const readable =
        input.scope.kind === "systems"
          ? await service.readableSystemIds({ principal: user })
          : null;
      const verdict = authorizeWallLinkScope({
        principal: user,
        scope: input.scope,
        readableSystemIds: readable,
      });
      if (!verdict.ok) {
        throw new ORPCError("FORBIDDEN", { message: verdict.problems.join(" ") });
      }
      try {
        return await wallLinks.create({
          name: input.name,
          view: input.view,
          scope: input.scope,
          environmentId: input.environmentId ?? null,
          expiresInDays: input.expiresInDays,
          createdByUserId: user.id,
          createdByName: user.name ?? user.email ?? user.id,
        });
      } catch (error) {
        if (error instanceof WallLinkLimitError) {
          throw new ORPCError("BAD_REQUEST", { message: error.message });
        }
        throw error;
      }
    }),

    searchWallLinkSystems: os.searchWallLinkSystems.handler(
      ({ input, context }) =>
        service.searchWallLinkSystems({
          principal: realUserOf(context),
          query: input.query,
          limit: input.limit,
          offset: input.offset,
        }),
    ),

    listWallLinks: os.listWallLinks.handler(async () => ({
      wallLinks: await wallLinks.list(),
    })),

    revokeWallLink: os.revokeWallLink.handler(async ({ input }) => ({
      revoked: await wallLinks.revoke({ id: input.id }),
    })),

    getWallLinkSnapshot: os.getWallLinkSnapshot.handler(({ input, context }) =>
      readWallLinkSnapshot({
        token: input.token,
        store: wallLinks,
        resolveCreatorView,
        readWall: (args) => service.getTrustedWall(args),
        probe: {
          clientHash: probeClientHash({
            ip: resolveClientIp({
              headers: context.requestHeaders ?? new Headers(),
              trustedProxyHops,
            }),
          }),
          store: probes,
        },
        now: now(),
      }),
    ),
  });
}
