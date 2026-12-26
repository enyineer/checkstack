import { ORPCError } from "@orpc/server";
import type { Logger } from "@checkstack/common";
import type {
  PushRunRecorder,
  PushSlice,
} from "@checkstack/healthcheck-backend-api";
import type {
  PushEndpoint,
  PushEndpointList,
  PushEndpointState,
  PushTokenReveal,
} from "@checkstack/healthcheck-push-common";
import { PUSH_API_PATH } from "@checkstack/healthcheck-push-common";
import { pushConfigSchema, type PushConfig } from "./config";
import type { EndpointStore } from "./endpoint-store";
import type { PushEndpointRow } from "./schema";
import { deadlineAfter } from "./schedule";
import { mintPushToken } from "./token";

/** What the creator is shown, once: the token and its host-relative path. */
function reveal({ token }: { token: string }): PushTokenReveal {
  return { token, path: `${PUSH_API_PATH}/${token}` };
}

/** The state an endpoint is in (pure: the UI states are decided here). */
export function endpointState({
  row,
  now,
}: {
  row: PushEndpointRow | undefined;
  now: Date;
}): PushEndpointState {
  if (!row) return "no-endpoint";
  const overdue = row.nextDeadline !== null && row.nextDeadline.getTime() < now.getTime();
  if (overdue) return "late";
  // The sweeper already recorded a miss and moved on to the next window: the
  // endpoint stays "late" until a call arrives after that miss.
  const missedSinceLastPing =
    row.missedFor !== null &&
    (row.lastPingAt === null || row.lastPingAt.getTime() <= row.missedFor.getTime());
  if (missedSinceLastPing) return "late";
  if (row.lastStartAt) return "running";
  if (!row.lastPingAt) return "waiting";
  return row.lastPingStatus === "fail" ? "failed" : "ok";
}

function toEndpoint({
  row,
  environment,
  now,
}: {
  row: PushEndpointRow | undefined;
  environment: { environmentId: string | null; environmentName: string | null };
  now: Date;
}): PushEndpoint {
  return {
    environmentId: environment.environmentId,
    environmentName: environment.environmentName,
    hasToken: row !== undefined,
    tokenCreatedAt: row?.tokenCreatedAt.toISOString() ?? null,
    lastPingAt: row?.lastPingAt?.toISOString() ?? null,
    lastPingStatus:
      row?.lastPingStatus === "ok" || row?.lastPingStatus === "fail"
        ? row.lastPingStatus
        : null,
    lastStartAt: row?.lastStartAt?.toISOString() ?? null,
    nextDeadline: row?.nextDeadline?.toISOString() ?? null,
    state: endpointState({ row, now }),
  };
}

/** Management of endpoints: list, create, rotate, revoke. Never reads a token back. */
export function createEndpointService({
  store,
  recorder,
  logger,
}: {
  store: EndpointStore;
  recorder: PushRunRecorder;
  logger: Logger;
}) {
  /** The slice must be an active-or-paused push check slice of this assignment. */
  const requireSlice = async ({
    slice,
  }: {
    slice: PushSlice;
  }): Promise<PushConfig> => {
    const state = await recorder.getSliceState({ slice });
    if (state.kind === "unassigned") {
      throw new ORPCError("NOT_FOUND", {
        message:
          "This push check is not assigned to that system and environment. Assign it first.",
      });
    }
    const config = pushConfigSchema.safeParse(state.config);
    if (!config.success) {
      throw new ORPCError("BAD_REQUEST", {
        message: "Fix the check's schedule before creating its URL.",
      });
    }
    return config.data;
  };

  return {
    async list({
      configurationId,
      systemId,
    }: {
      configurationId: string;
      systemId: string;
    }): Promise<PushEndpointList> {
      const slices = await recorder.listSlices({ configurationId, systemId });
      if (!slices) {
        throw new ORPCError("NOT_FOUND", {
          message: "That check is not a push check on this system.",
        });
      }
      const rows = await store.listForAssignment({ configurationId, systemId });
      const now = await store.dbNow();
      const config = pushConfigSchema.safeParse(slices[0]?.config ?? {});
      return {
        expectStartPing: config.success ? config.data.expectStartPing : false,
        endpoints: slices.map(({ slice, environmentName }) =>
          toEndpoint({
            row: rows.find((row) => row.environmentId === slice.environmentId),
            environment: { environmentId: slice.environmentId, environmentName },
            now,
          }),
        ),
      };
    },

    async create({ slice }: { slice: PushSlice }): Promise<PushTokenReveal> {
      const config = await requireSlice({ slice });
      const minted = mintPushToken();
      // A new endpoint waits for its first call: nothing is overdue before it,
      // unless the check opts in to alerting within the first window.
      const deadline = config.alertBeforeFirstPing
        ? deadlineAfter({ config, from: await store.dbNow() })
        : null;
      const created = await store.create({
        slice,
        tokenHash: minted.tokenHash,
        deadline,
      });
      if (!created) {
        throw new ORPCError("CONFLICT", {
          message: "This environment already has a URL. Replace it to get a new one.",
        });
      }
      logger.debug(`Push endpoint created for check ${slice.configurationId}`);
      return reveal({ token: minted.token });
    },

    async rotate({ slice }: { slice: PushSlice }): Promise<PushTokenReveal> {
      await requireSlice({ slice });
      const minted = mintPushToken();
      const rotated = await store.rotate({ slice, tokenHash: minted.tokenHash });
      if (!rotated) {
        throw new ORPCError("NOT_FOUND", {
          message: "This slice has no URL yet. Create one first.",
        });
      }
      return reveal({ token: minted.token });
    },

    async revoke({ slice }: { slice: PushSlice }): Promise<void> {
      await store.remove({ slice });
    },
  };
}

export type EndpointService = ReturnType<typeof createEndpointService>;
