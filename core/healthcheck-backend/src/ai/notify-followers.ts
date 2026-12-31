import { unknownName } from "@checkstack/common";
import { CatalogApi } from "@checkstack/catalog-common";
/**
 * AI tools to notify the followers of a system or system group under the
 * health-status alert type this plugin owns.
 *
 * These are hand-authored `mutate` tools. They call
 * `notification.notifyFollowers` through the call-time `rpcClient`
 * (user-scoped in chat; the automation's `runAs` service account in the AI
 * action), so the caller must hold `notification.send`. The notification
 * backend enforces that rule for non-service callers and drops followers who
 * cannot read the resource, so a tool can only reach real, authorized
 * followers.
 */
import { z } from "zod";
import type { RpcClient } from "@checkstack/backend-api";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import type { AiProposalPreview } from "@checkstack/ai-common";
import {
  NotificationApi,
  notificationAccess,
} from "@checkstack/notification-common";
import {
  catalogGroupTarget,
  catalogSystemTarget,
  createSystemSubject,
  createGroupSubject,
} from "@checkstack/catalog-common";
import { healthStatusAlertType } from "@checkstack/healthcheck-common";

const NOTIFICATION_SEND_RULE = notificationAccess.send.qualifiedId;

const baseInputShape = {
  title: z.string().min(1).describe("Notification title"),
  body: z.string().min(1).describe("Notification body (supports markdown)"),
  importance: z
    .enum(["info", "warning", "critical"])
    .optional()
    .describe("Severity; defaults to 'info'"),
  actionLabel: z.string().optional().describe("Optional action button label"),
  actionUrl: z.string().optional().describe("Optional action button URL"),
};

const NotifySystemFollowersInputSchema = z.object({
  systemId: z.string().min(1).describe("Id of the system whose followers to notify"),
  systemName: z
    .string()
    .optional()
    .describe("Display name of the system (falls back to the id)"),
  ...baseInputShape,
});
export type NotifySystemFollowersInput = z.infer<
  typeof NotifySystemFollowersInputSchema
>;

const NotifyGroupFollowersInputSchema = z.object({
  groupId: z.string().min(1).describe("Id of the system group whose followers to notify"),
  groupName: z
    .string()
    .optional()
    .describe("Display name of the group (falls back to the id)"),
  ...baseInputShape,
});
export type NotifyGroupFollowersInput = z.infer<
  typeof NotifyGroupFollowersInputSchema
>;

export interface NotifyResult {
  notifiedCount: number;
}

function actionFrom({
  actionLabel,
  actionUrl,
}: {
  actionLabel?: string;
  actionUrl?: string;
}): { label: string; url: string } | undefined {
  return actionLabel && actionUrl ? { label: actionLabel, url: actionUrl } : undefined;
}

/** The system's name in the catalog, else the one the model sent. Never its id. */
async function systemNameOf({
  input,
  rpcClient,
}: {
  input: NotifySystemFollowersInput;
  rpcClient: RpcClient;
}): Promise<string> {
  const system = await rpcClient
    .forPlugin(CatalogApi)
    .getSystem({ systemId: input.systemId })
    .catch(() => null);
  return system?.name ?? input.systemName ?? unknownName({ thing: "system" });
}

/** The group's name in the catalog, else the one the model sent. Never its id. */
async function groupNameOf({
  input,
  rpcClient,
}: {
  input: NotifyGroupFollowersInput;
  rpcClient: RpcClient;
}): Promise<string> {
  const groups = await rpcClient
    .forPlugin(CatalogApi)
    .listGroups()
    .catch(() => []);
  const group = groups.find(({ id }) => id === input.groupId);
  return group?.name ?? input.groupName ?? unknownName({ thing: "system group" });
}

/**
 * `healthcheck.notifySystemFollowers` - notify everyone who follows a system's
 * health status: followers of the system, of a group containing it, or of
 * everything (unless they muted the system).
 */
export function createNotifySystemFollowersTool(): RegisteredAiTool<
  NotifySystemFollowersInput,
  NotifyResult
> {
  const dryRun = async ({
    input,
    rpcClient,
  }: {
    input: NotifySystemFollowersInput;
    rpcClient: RpcClient;
  }): Promise<AiProposalPreview<NotifySystemFollowersInput>> => ({
    summary: `Notify followers of system "${await systemNameOf({ input, rpcClient })}": ${input.title}`,
    payload: input,
  });

  return {
    id: "healthcheck.notifySystemFollowers",
    label: "Notify followers of a system",
    description:
      "Notify everyone who follows a system's health status (people following the system, one of its groups, or everything). Sends immediately to every follower and cannot be recalled. Provide the system id (and ideally its name).",
    effect: "mutate",
    input: NotifySystemFollowersInputSchema,
    requiredAccessRules: [NOTIFICATION_SEND_RULE],
    dryRun,
    async execute({ input, rpcClient }) {
      const result = await rpcClient.forPlugin(NotificationApi).notifyFollowers({
        // notification-stage-none: a message somebody wrote, never filtered as a recovery
        alertTypeId: healthStatusAlertType.id,
        about: [healthStatusAlertType.about(catalogSystemTarget, input.systemId)],
        title: input.title,
        body: input.body,
        importance: input.importance,
        action: actionFrom(input),
        subjects: [
          createSystemSubject({
            id: input.systemId,
            name: await systemNameOf({ input, rpcClient }),
            url: input.actionUrl,
          }),
        ],
      });
      return { notifiedCount: result.notifiedCount };
    },
  };
}

/**
 * `healthcheck.notifySystemGroupFollowers` - notify everyone who follows a
 * system group.
 *
 * The notification is about the GROUP itself (not fanned out to each of its
 * systems): it reaches the people who follow the group (or everything), which
 * is what "the group's followers" means. Fanning out per system would also
 * page everyone who follows only one member system, turning a group-level
 * message into a much wider broadcast. Use `healthcheck.notifySystemFollowers`
 * for a message about one system.
 */
export function createNotifySystemGroupFollowersTool(): RegisteredAiTool<
  NotifyGroupFollowersInput,
  NotifyResult
> {
  const dryRun = async ({
    input,
    rpcClient,
  }: {
    input: NotifyGroupFollowersInput;
    rpcClient: RpcClient;
  }): Promise<AiProposalPreview<NotifyGroupFollowersInput>> => ({
    summary: `Notify followers of system group "${await groupNameOf({ input, rpcClient })}": ${input.title}`,
    payload: input,
  });

  return {
    id: "healthcheck.notifySystemGroupFollowers",
    label: "Notify followers of a system group",
    description:
      "Notify everyone who follows a system group (people following the group itself, or everything). People who follow only one system of the group are not included; use {{tool:healthcheck.notifySystemFollowers}} for a single system. Sends immediately and cannot be recalled. Provide the group id (and ideally its name).",
    effect: "mutate",
    input: NotifyGroupFollowersInputSchema,
    requiredAccessRules: [NOTIFICATION_SEND_RULE],
    dryRun,
    async execute({ input, rpcClient }) {
      const result = await rpcClient.forPlugin(NotificationApi).notifyFollowers({
        // notification-stage-none: a message somebody wrote, never filtered as a recovery
        alertTypeId: healthStatusAlertType.id,
        about: [healthStatusAlertType.about(catalogGroupTarget, input.groupId)],
        title: input.title,
        body: input.body,
        importance: input.importance,
        action: actionFrom(input),
        subjects: [
          createGroupSubject({
            id: input.groupId,
            name: await groupNameOf({ input, rpcClient }),
            url: input.actionUrl,
          }),
        ],
      });
      return { notifiedCount: result.notifiedCount };
    },
  };
}
