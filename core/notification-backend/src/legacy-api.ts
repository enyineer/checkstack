import {
  legacyGone,
  legacyInputFields,
  legacyOutput,
  withFields,
  type LegacyApi,
  type LegacyCall,
} from "@checkstack/backend-api";
import { ORPCError } from "@orpc/server";
import { z } from "zod";

/**
 * 0.x subscribed a person to a GROUP `<plugin>.<system|group>.<resource id>`.
 * Following replaced that: a person follows the system or group itself and
 * picks its alert types. An alert type still names the specs it replaced, which
 * is all that is needed to translate a group id.
 */
const alertTypesSchema = z.array(
  z
    .object({
      alertTypeId: z.string(),
      ownerPlugin: z.string(),
      title: z.string(),
      description: z.string(),
      iconName: z.string().optional(),
      replacesSpecLocalIds: z.array(z.string()).optional(),
      followableOn: z.array(z.string()),
    })
    .loose(),
);
const followsSchema = z.array(
  z
    .object({
      targetTypeId: z.string(),
      resourceKey: z.string(),
      mode: z.enum(["follow", "mute"]),
      alertTypeIds: z.array(z.string()).nullable(),
      minImportance: z.string(),
      label: z.string(),
      updatedAt: z.unknown(),
    })
    .loose(),
);

interface LegacySpec {
  specId: string;
  localId: string;
  alertTypeId: string;
  ownerPlugin: string;
  targetTypeId: string;
  title: string;
  description: string;
  iconName?: string;
}

async function loadSpecs({ call }: { call: LegacyCall }): Promise<LegacySpec[]> {
  const alertTypes = alertTypesSchema.parse(await call({ procedure: "listAlertTypes" }));
  return alertTypes.flatMap((type) =>
    (type.replacesSpecLocalIds ?? []).flatMap((localId) => {
      const targetTypeId = type.followableOn.find((target) => target.endsWith(`.${localId}`));
      return targetTypeId === undefined
        ? []
        : [
            {
              specId: `${type.ownerPlugin}.${localId}`,
              localId,
              alertTypeId: type.alertTypeId,
              ownerPlugin: type.ownerPlugin,
              targetTypeId,
              title: type.title,
              description: type.description,
              ...(type.iconName === undefined ? {} : { iconName: type.iconName }),
            },
          ];
    }),
  );
}

function specOfGroup({ groupId, specs }: { groupId: string; specs: LegacySpec[] }) {
  const spec = specs.find((candidate) => groupId.startsWith(`${candidate.specId}.`));
  if (!spec) {
    throw new ORPCError("NOT_FOUND", {
      message: `Unknown notification group. Notifications are followed per system or group since Checkstack 1.0: use notification.setFollow.`,
      data: { groupId },
    });
  }
  return { spec, resourceKey: groupId.slice(spec.specId.length + 1) };
}

const groupInput = z.object({ groupId: z.string() });

async function loadFollows({ call }: { call: LegacyCall }) {
  return followsSchema.parse(await call({ procedure: "listMyFollows" }));
}

/** 0.x calls to the unversioned API path (see `LegacyApi` in backend-api). */
export const legacyApi: LegacyApi = {
  markAsRead: legacyInputFields({ to: "markAsRead", fields: { notificationId: "id" } }),
  deleteNotification: legacyInputFields({
    to: "deleteNotification",
    fields: { notificationId: "id" },
  }),
  setRetentionSettings: legacyOutput({
    to: "setRetentionSettings",
    add: withFields(() => ({ success: true })),
  }),
  getRetentionSchema: legacyGone({
    message:
      "notification.getRetentionSchema was removed in Checkstack 1.0: the settings are { enabled: boolean, retentionDays: number }. Read them with getRetentionSettings and change them with setRetentionSettings.",
  }),
  subscribe: async ({ input, call }) => {
    const { groupId } = groupInput.parse(input);
    const { spec, resourceKey } = specOfGroup({ groupId, specs: await loadSpecs({ call }) });
    const follows = await loadFollows({ call });
    const current = follows.find(
      (follow) => follow.targetTypeId === spec.targetTypeId && follow.resourceKey === resourceKey,
    );
    if (current?.mode === "follow" && current.alertTypeIds === null) return;
    await call({
      procedure: "setFollow",
      input: {
        targetTypeId: spec.targetTypeId,
        resourceKey,
        setting: {
          mode: "follow",
          alertTypeIds: [
            ...new Set([
              ...(current?.mode === "follow" ? (current.alertTypeIds ?? []) : []),
              spec.alertTypeId,
            ]),
          ],
          minImportance: current?.minImportance ?? "info",
        },
      },
    });
  },
  unsubscribe: async ({ input, call }) => {
    const { groupId } = groupInput.parse(input);
    const specs = await loadSpecs({ call });
    const { spec, resourceKey } = specOfGroup({ groupId, specs });
    const follows = await loadFollows({ call });
    const current = follows.find(
      (follow) => follow.targetTypeId === spec.targetTypeId && follow.resourceKey === resourceKey,
    );
    if (current?.mode !== "follow") return;
    // "All" minus one alert type is every other type this target can be followed for.
    const followed =
      current.alertTypeIds ??
      specs
        .filter((candidate) => candidate.targetTypeId === spec.targetTypeId)
        .map((candidate) => candidate.alertTypeId);
    const alertTypeIds = followed.filter((id) => id !== spec.alertTypeId);
    const target = { targetTypeId: spec.targetTypeId, resourceKey };
    await (alertTypeIds.length === 0
      ? call({ procedure: "unfollow", input: target })
      : call({
          procedure: "setFollow",
          input: {
            ...target,
            setting: { mode: "follow", alertTypeIds, minImportance: current.minImportance },
          },
        }));
  },
  getSubscriptions: async ({ call }) => {
    const specs = await loadSpecs({ call });
    const follows = await loadFollows({ call });
    return follows
      .filter((follow) => follow.mode === "follow")
      .flatMap((follow) =>
        specs
          .filter(
            (spec) =>
              spec.targetTypeId === follow.targetTypeId &&
              (follow.alertTypeIds === null || follow.alertTypeIds.includes(spec.alertTypeId)),
          )
          .map((spec) => ({
            groupId: `${spec.specId}.${follow.resourceKey}`,
            groupName: `${spec.title}: ${follow.label}`,
            groupDescription: spec.description,
            ownerPlugin: spec.ownerPlugin,
            subscribedAt: follow.updatedAt,
          })),
      );
  },
  getMySubscriptionStatus: async ({ input, call }) => {
    const { groupIds } = z.object({ groupIds: z.array(z.string()) }).parse(input);
    const specs = await loadSpecs({ call });
    const all = await loadFollows({ call });
    const follows = all.filter((follow) => follow.mode === "follow");
    return Object.fromEntries(
      groupIds.map((groupId) => {
        const spec = specs.find((candidate) => groupId.startsWith(`${candidate.specId}.`));
        const resourceKey = spec ? groupId.slice(spec.specId.length + 1) : "";
        return [
          groupId,
          spec !== undefined &&
            follows.some(
              (follow) =>
                follow.targetTypeId === spec.targetTypeId &&
                follow.resourceKey === resourceKey &&
                (follow.alertTypeIds === null || follow.alertTypeIds.includes(spec.alertTypeId)),
            ),
        ];
      }),
    );
  },
  listSubscriptionSpecs: async ({ call }) => {
    const specs = await loadSpecs({ call });
    return specs.map((spec) => ({
      specId: spec.specId,
      ownerPlugin: spec.ownerPlugin,
      localId: spec.localId,
      targetTypeId: spec.targetTypeId,
      display: {
        title: spec.title,
        description: spec.description,
        ...(spec.iconName === undefined ? {} : { iconName: spec.iconName }),
      },
    }));
  },
  notifyForSubscription: async ({ input, call }) => {
    const { specId, resourceKeys, ...message } = z
      .object({ specId: z.string(), resourceKeys: z.array(z.string()) })
      .loose()
      .parse(input);
    const specs = await loadSpecs({ call });
    const spec = specs.find((candidate) => candidate.specId === specId);
    if (!spec) throw new ORPCError("NOT_FOUND", { message: `Unknown subscription spec "${specId}"` });
    return call({
      procedure: "notifyFollowers",
      input: {
        ...message,
        alertTypeId: spec.alertTypeId,
        about: resourceKeys.map((resourceKey) => ({ targetTypeId: spec.targetTypeId, resourceKey })),
      },
    });
  },
  getGroups: legacyGone({
    message:
      "notification.getGroups was removed in Checkstack 1.0: there is no list of notification groups anymore. A person follows a system or a group directly (notification.setFollow, notification.listMyFollows); subscribe and unsubscribe still accept the old group ids.",
  }),
  resolveSubscriptionInheritance: legacyGone({
    message:
      "notification.resolveSubscriptionInheritance was removed in Checkstack 1.0. Use notification.getFollowStates, which says what a person follows and through which group.",
  }),
};
