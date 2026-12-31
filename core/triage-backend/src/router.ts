import { ORPCError } from "@orpc/server";
import {
  type AuthUser,
  type RealUser,
  type RpcContext,
  implementContract,
} from "@checkstack/backend-api";
import { isRuleGranted, unknownName } from "@checkstack/common";
import {
  triageAccess,
  triageContract,
  triageHooks,
  WALL_LINK_HOME_VIEW,
} from "@checkstack/triage-common";
import {
  resolveClientIp,
  trustedProxyHopsFromEnv,
} from "@checkstack/auth-backend-api";
import type { HomePreferencesStore } from "./home-preferences-store";
import { createGuestPrincipal } from "@checkstack/triage-backend-api";
import { TriageInputError, type TriageService } from "./service";
import type { TriageWallViewProvider } from "@checkstack/triage-backend-api";
import { createCreatorIssueReader } from "./creator-issues";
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

/**
 * The principal of a public issue read: the caller, or, for an anonymous
 * visitor, the guest principal built from the Anonymous role's rules (the
 * contract already refused callers whose role lacks the issues rule).
 */
async function issuePrincipalOf(context: RpcContext): Promise<AuthUser> {
  if (context.user) return context.user;
  const accessRules = await context.auth.getAnonymousAccessRules();
  // The contract's `parentRecord` mode admits anonymous callers to the
  // handler (team grants cannot apply to them), so the issues rule itself is
  // checked here: the Anonymous role must hold it.
  if (!isRuleGranted({ granted: accessRules, rule: triageAccess.issues.qualifiedId })) {
    throw new ORPCError("FORBIDDEN", {
      message: "Anonymous access not permitted for this resource",
    });
  }
  return createGuestPrincipal({ accessRules });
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
 * contract; acknowledge's per-system READ check is the contract's
 * `parent` (the own operate rule is enforced by the middleware too);
 * `getIssues` / `getIssueCount` are public and serve an anonymous visitor the
 * guest view; the per-source issue gate is applied inside the service
 * (`gateSources`, pinned by `gate.test.ts`).
 */
export function createTriageRouter({
  service,
  wallLinks,
  probes,
  resolveCreatorView,
  homePreferences,
  wallViews,
  now = () => new Date(),
}: {
  service: TriageService;
  wallLinks: WallLinkStore;
  /** Per-client counter of `unavailable` answers on the public endpoint. */
  probes: WallLinkProbeStore;
  /** What a link's creator can see now (re-checked on every public read). */
  resolveCreatorView: (args: { userId: string }) => Promise<WallLinkCreatorView>;
  /** Per-user Home scope (a user only reaches their own row). */
  homePreferences: HomePreferencesStore;
  /** The provider serving a non-Home wall-link view (`dashboard`), if installed. */
  wallViews?: (view: string) => TriageWallViewProvider | undefined;
  now?: () => Date;
}) {
  const trustedProxyHops = trustedProxyHopsFromEnv();
  const os = implementContract(triageContract);

  return os.router({
    getIssues: os.getIssues.handler(async ({ input, context }) =>
      service.getIssues({ principal: await issuePrincipalOf(context), input }),
    ),

    getIssueCount: os.getIssueCount.handler(async ({ input, context }) =>
      service.getIssueCount({
        principal: await issuePrincipalOf(context),
        scope: input.scope,
        environmentId: input.environmentId,
      }),
    ),

    acknowledgeSystem: os.acknowledgeSystem.handler(
      async ({ input, context }) => {
        const user = realUserOf(context);
        const acknowledgement = await service.acknowledge({
          userId: user.id,
          userName: user.name ?? user.email ?? unknownName({ thing: "user" }),
          systemId: input.systemId,
          note: input.note?.trim() || null,
        });
        // Domain plugins (on-call) react to it; the ack is already stored, so
        // a failing subscriber or emit never fails it.
        try {
          await context.emitHook({
            hook: triageHooks.systemAcknowledged,
            payload: {
              systemId: input.systemId,
              userId: user.id,
              userName: acknowledgement.byName,
              acknowledgedAt: acknowledgement.at,
              source: input.source,
            },
          });
        } catch (error) {
          context.logger.warn(
            `[triage] emitting the acknowledge hook for ${input.systemId} failed: ${String(error)}`,
          );
        }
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

    getScopeSystemIds: os.getScopeSystemIds.handler(({ input, context }) =>
      service.getScopeSystemIds({
        principal: principalOf(context),
        scope: input?.scope,
        environmentId: input?.environmentId,
      }),
    ),

    getCoverageGaps: os.getCoverageGaps.handler(({ input, context }) =>
      service.getCoverageGaps({
        principal: principalOf(context),
        scope: input?.scope,
        environmentId: input?.environmentId,
      }),
    ),

    getCoverageGapSystems: os.getCoverageGapSystems.handler(async ({ input, context }) => {
      const result = await service.getCoverageGapSystems({
        principal: principalOf(context),
        gapId: input.gapId,
        scope: input.scope,
        environmentId: input.environmentId,
      });
      if (!result) {
        throw new ORPCError("NOT_FOUND", {
          message: `No coverage gap "${input.gapId}" is registered.`,
        });
      }
      return result;
    }),

    recordHomeVisit: os.recordHomeVisit.handler(({ context }) =>
      homePreferences.recordVisit({
        userId: realUserOf(context).id,
        now: now(),
      }),
    ),

    getMyTasks: os.getMyTasks.handler(({ input, context }) =>
      service.getMyTasks({
        principal: principalOf(context),
        scope: input?.scope,
        environmentId: input?.environmentId,
      }),
    ),

    getWall: os.getWall.handler(({ input, context }) =>
      service.getWall({ principal: principalOf(context), input }),
    ),

    // ─── Wall links: handler-enforced authz (wall-links.test.ts) ───────────

    createWallLink: os.createWallLink.handler(async ({ input, context }) => {
      const user = realUserOf(context);
      const readable =
        input.view === WALL_LINK_HOME_VIEW && input.scope.kind === "systems"
          ? await service.readableSystemIds({ principal: user })
          : null;
      const verdict = authorizeWallLinkScope({
        principal: user,
        view: input.view,
        scope: input.scope,
        readableSystemIds: readable,
      });
      if (!verdict.ok) {
        throw new ORPCError("FORBIDDEN", { message: verdict.problems.join(" ") });
      }
      if (input.view !== WALL_LINK_HOME_VIEW) {
        // A non-Home view decides for itself who may freeze its target.
        const provider = wallViews?.(input.view);
        if (!provider) {
          throw new ORPCError("BAD_REQUEST", {
            message: `Wall links to a ${input.view} are not available on this instance.`,
          });
        }
        const allowed = await provider.authorizeCreate({
          principal: user,
          scope: input.scope,
          environmentId: input.environmentId ?? null,
        });
        if (!allowed.ok) {
          throw new ORPCError("FORBIDDEN", { message: allowed.problems.join(" ") });
        }
      }
      try {
        return await wallLinks.create({
          name: input.name,
          view: input.view,
          scope: input.scope,
          environmentId: input.environmentId ?? null,
          expiresInDays: input.expiresInDays,
          createdByUserId: user.id,
          createdByName: user.name ?? user.email ?? unknownName({ thing: "user" }),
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
        environmentExists: (args) => service.environmentExists(args),
        readView: async ({ view, scope, creator, linkName, now: at }) => {
          const provider = wallViews?.(view);
          return provider?.read({
            scope,
            creator: {
              id: creator.userId,
              name: creator.name,
              roles: creator.roles,
              accessRules: creator.accessRules,
              teamIds: creator.teamIds,
            },
            linkName,
            now: at,
            readIssues: createCreatorIssueReader({
              service,
              creator: {
                id: creator.userId,
                name: creator.name,
                roles: creator.roles,
                accessRules: creator.accessRules,
                teamIds: creator.teamIds,
              },
            }),
          });
        },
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
