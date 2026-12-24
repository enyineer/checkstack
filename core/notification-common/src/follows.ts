/**
 * Follows: how a user chooses what they hear about.
 *
 * A user FOLLOWS a resource (a system, a group, an incident, a satellite, ...)
 * or the whole instance ("everything"), optionally narrowed to some alert
 * types and a minimum importance. A follow on a parent covers its children
 * (a group covers its systems, a system covers its incidents). A MUTE on a
 * child stops that coverage for paths through the child.
 *
 * Plugin-author surface:
 *   1. `defineNotificationTarget` (targets.ts) - the kind of resource people can
 *      follow, with its type-level parent (an incident's parent is a system).
 *   2. `defineAlertType({ plugin: pluginMetadata, id, ... })` - a kind of
 *      notification the plugin sends, and which targets it is about.
 *   3. Backend: register both on `notificationFollowExtensionPoint`, then
 *      dispatch with `notifyFollowers({ alertTypeId, about: [alert.about(...)] })`.
 *   4. Frontend: `<FollowButton target={...} resourceKey={...} />` wherever the
 *      resource is shown (`@checkstack/notification-frontend`).
 *
 * The decision logic below is pure and shared by dispatch (backend) and the
 * Follow button (frontend), so "who gets this?" and "what does the button
 * say?" can never disagree.
 */
import { resolveText, type Text, declaringPluginId } from "@checkstack/common";
import { z } from "zod";
import type { NotificationTarget } from "./targets";

interface PluginMetadataLike {
  pluginId: string;
}

/** Any target, whatever its resource shape (only ids are read here). */
// `keyOf`/`labelOf` are methods (bivariant), so every target is assignable.
export type AnyNotificationTarget = NotificationTarget<never, string>;

/** The implicit root every top-level resource hangs under: "everything". */
export const FOLLOW_EVERYTHING = {
  targetTypeId: "notification.everything",
  resourceKey: "all",
} as const;

export const FollowImportanceSchema = z.enum(["info", "warning", "critical"]);
export type FollowImportance = z.infer<typeof FollowImportanceSchema>;

const IMPORTANCE_RANK: Record<FollowImportance, number> = {
  info: 0,
  warning: 1,
  critical: 2,
};

export const FollowRefSchema = z.object({
  targetTypeId: z.string().min(1).max(200).describe("Target type id, e.g. catalog.system."),
  resourceKey: z.string().min(1).max(200).describe("Key of the resource within its target type."),
});
export type FollowRef = z.infer<typeof FollowRefSchema>;

/**
 * A resource a notification (or a Follow button) is about. `parents` names the
 * resources it belongs to for THIS event when they are not stored edges - e.g.
 * an incident's affected systems, or the system a health check ran against.
 * When given, they are used instead of the stored parent edges of the resource.
 */
export const FollowSubjectSchema = FollowRefSchema.extend({
  parents: z
    .array(FollowRefSchema)
    .max(200)
    .optional()
    .describe("The resources this one belongs to for this event (replaces stored parent edges)."),
});
export type FollowSubject = z.infer<typeof FollowSubjectSchema>;

/** One item of a follow-state request. */
export const FollowStateItemSchema = FollowSubjectSchema.extend({
  environmentIds: z
    .array(z.string().min(1).max(200))
    .max(50)
    .optional()
    .describe(
      "The resource's environments. When given, the answer also says per environment what reaches you through broader follows.",
    ),
});
export type FollowStateItem = z.infer<typeof FollowStateItemSchema>;

export const FollowModeSchema = z.enum(["follow", "mute"]);

/** One stored follow or mute of one user on one resource. */
export const FollowSettingSchema = z.object({
  mode: FollowModeSchema,
  /** Alert types covered; null = all, including ones added later. */
  alertTypeIds: z.array(z.string().min(1).max(200)).max(100).nullable(),
  /** Follows only: the least important notification still delivered. */
  minImportance: FollowImportanceSchema,
  /**
   * Environments covered; null or absent = all, including ones added later.
   * A setting does not cover other environments: it is skipped for them, it
   * does NOT mute them.
   */
  environmentIds: z.array(z.string().min(1).max(200)).min(1).max(100).nullable().optional(),
  /**
   * With `environmentIds`: also cover notifications not tied to an
   * environment (default true).
   */
  includeUnscoped: z.boolean().optional(),
});
export type FollowSetting = z.infer<typeof FollowSettingSchema>;

export const AlertTypeRecordSchema = z.object({
  alertTypeId: z.string().min(1).max(200),
  ownerPlugin: z.string().min(1).max(200),
  localId: z.string().min(1).max(200),
  title: z.string().min(1).max(200),
  description: z.string().max(1000),
  iconName: z.string().max(100).optional(),
  /** Target types this alert type's notifications are about. */
  aboutTargetTypeIds: z.array(z.string().min(1).max(200)).max(50),
  /** Old subscription-spec local ids whose subscribers become followers. */
  replacesSpecLocalIds: z.array(z.string().min(1).max(200)).max(50).optional(),
  /**
   * Qualified access rules a recipient must ALSO hold, on top of reading what
   * the notification is about (an anomaly needs the anomaly rule besides the
   * system). People need the rule through their roles; a team channel gets
   * the notification only while a current manager of the team holds it.
   */
  readRuleIds: z.array(z.string().min(1).max(300)).max(20).optional(),
});
export type AlertTypeRecord = z.infer<typeof AlertTypeRecordSchema>;

/** An alert type plus the target types a user can follow it on. */
export const AlertTypeSummarySchema = AlertTypeRecordSchema.extend({
  followableOn: z.array(z.string()),
});
export type AlertTypeSummary = z.infer<typeof AlertTypeSummarySchema>;

export const FollowViaSchema = FollowRefSchema.extend({ label: z.string() });

const FollowAlertTypeStateSchema = z.object({
  alertTypeId: z.string(),
  state: z.enum(["following", "muted", "off"]),
  /** Where the deciding follow or mute lives, when not on this resource. */
  via: FollowViaSchema.optional(),
});

/** What one user hears about one resource, per alert type. */
export const FollowStateSchema = FollowRefSchema.extend({
  /** The user's own setting on this exact resource, if any. */
  direct: FollowSettingSchema.nullable(),
  alertTypes: z.array(FollowAlertTypeStateSchema),
  /**
   * Only when the request named the resource's environments: per environment
   * (null = notifications not tied to one), what reaches the user through
   * BROADER follows, ignoring their own setting here. Lets the follow dialog
   * say "Staging still reaches you through: Everything" for an environment
   * the user leaves out.
   */
  inheritedByEnvironment: z
    .array(
      z.object({
        environmentId: z.string().nullable(),
        alertTypes: z.array(FollowAlertTypeStateSchema),
      }),
    )
    .optional(),
});
export type FollowState = z.infer<typeof FollowStateSchema>;

export const MyFollowSchema = FollowRefSchema.extend(FollowSettingSchema.shape).extend({
  label: z.string(),
  targetLabel: z.string(),
  /** The resource's own page, when its target declares one. */
  href: z.string().optional(),
  updatedAt: z.date(),
});
export type MyFollow = z.infer<typeof MyFollowSchema>;

// ---------------------------------------------------------------------------
// Alert type definitions
// ---------------------------------------------------------------------------

/** What the follow menu and the settings show for an alert type. */
export interface AlertTypeDisplay {
  label: Text;
  description: Text;
  /** A Lucide icon name. */
  icon?: string;
}

/**
 * A kind of notification a plugin sends ("Incidents", "Health status").
 * `TAbout` is the tuple of targets it may be about, so `about()` only accepts
 * one of those targets (a compile error otherwise).
 */
export interface AlertType<TAbout extends AnyNotificationTarget = AnyNotificationTarget>
  extends Readonly<AlertTypeDisplay> {
  readonly id: string;
  readonly ownerPlugin: string;
  readonly localId: string;
  readonly aboutTargets: readonly TAbout[];
  readonly replacesSpecLocalIds?: readonly string[];
  /** What a list page's Follow button follows (see `AlertTypeInput.things`). */
  readonly things?: Text;
  /** Qualified rules a recipient must also hold (see `AlertTypeInput.readRules`). */
  readonly readRuleIds: readonly string[];
  /** Build a dispatch subject; `parents` replaces stored parent edges. */
  about(
    target: TAbout,
    resourceKey: string,
    options?: { parents?: readonly FollowRef[] },
  ): FollowSubject;
}

export interface AlertTypeInput<TAbout extends AnyNotificationTarget> extends AlertTypeDisplay {
  /** The plugin that sends the notifications (its `pluginMetadata`). */
  plugin: PluginMetadataLike;
  /** Id within the plugin (no dots); the alert type id is `<pluginId>.<id>`. */
  id: string;
  /** The targets this alert type's notifications are about. */
  about: readonly TAbout[];
  /**
   * What the alerts are about, in the plural and as it reads inside a sentence
   * ("health checks"). A list page's button reads "Follow health checks" and
   * its menu "All health checks". Omit when the label already says it.
   */
  things?: Text;
  /**
   * Local ids of this plugin's old subscription specs. Their subscribers are
   * turned into followers of this alert type once, at registration.
   */
  replacesSpecLocalIds?: readonly string[];
  /**
   * Access rules a recipient must hold besides reading what the notification
   * is about, for kinds gated by a rule (anomalies need the anomaly read rule
   * on top of the system). People need it through their roles; a team channel
   * receives the notification only while a current manager of the team holds
   * it. Omit for kinds readable by anyone who can read the resource.
   */
  readRules?: ReadonlyArray<{ qualifiedId: string }>;
}

export function defineAlertType<TAbout extends AnyNotificationTarget>(
  input: AlertTypeInput<TAbout>,
): AlertType<TAbout> {
  const pluginId = declaringPluginId({
    plugin: input.plugin,
    what: "defineAlertType",
    args: { id: input.id, about: input.about },
  });
  if (input.id.includes(".")) {
    throw new Error(
      `Alert type id must not contain '.', got ${JSON.stringify(input.id)}`,
    );
  }
  return {
    id: `${pluginId}.${input.id}`,
    ownerPlugin: pluginId,
    localId: input.id,
    label: input.label,
    description: input.description,
    icon: input.icon,
    aboutTargets: input.about,
    replacesSpecLocalIds: input.replacesSpecLocalIds,
    ...(input.things ? { things: input.things } : {}),
    readRuleIds: (input.readRules ?? []).map((rule) => rule.qualifiedId),
    about: (target, resourceKey, options) => ({
      targetTypeId: target.id,
      resourceKey,
      ...(options?.parents ? { parents: [...options.parents] } : {}),
    }),
  };
}

export function alertTypeToRecord(alertType: AlertType): AlertTypeRecord {
  return {
    alertTypeId: alertType.id,
    ownerPlugin: alertType.ownerPlugin,
    localId: alertType.localId,
    title: resolveText(alertType.label),
    description: resolveText(alertType.description),
    iconName: alertType.icon,
    aboutTargetTypeIds: alertType.aboutTargets.map((t) => t.id),
    replacesSpecLocalIds: alertType.replacesSpecLocalIds
      ? [...alertType.replacesSpecLocalIds]
      : undefined,
    ...(alertType.readRuleIds.length > 0
      ? { readRuleIds: [...alertType.readRuleIds] }
      : {}),
  };
}

/** A typed reference to one resource of a target. */
export function followRef<TResource>(
  target: NotificationTarget<TResource>,
  resourceKey: string,
): FollowRef {
  return { targetTypeId: target.id, resourceKey };
}

// ---------------------------------------------------------------------------
// Pure decision logic (shared by dispatch and the Follow button)
// ---------------------------------------------------------------------------

export function refKey(ref: FollowRef): string {
  return `${ref.targetTypeId}\u0000${ref.resourceKey}`;
}

export function isEverything(ref: FollowRef): boolean {
  return (
    ref.targetTypeId === FOLLOW_EVERYTHING.targetTypeId &&
    ref.resourceKey === FOLLOW_EVERYTHING.resourceKey
  );
}

export function coversAlertType({
  setting,
  alertTypeId,
}: {
  setting: Pick<FollowSetting, "alertTypeIds">;
  alertTypeId: string;
}): boolean {
  return setting.alertTypeIds === null || setting.alertTypeIds.includes(alertTypeId);
}

/**
 * Whether a setting covers a notification's environment. `environmentId`:
 * undefined = not known (the Follow button's env-agnostic view: covered),
 * null = the notification is not tied to an environment (covered unless the
 * setting is narrowed with `includeUnscoped: false`), an id = that environment.
 */
export function coversEnvironment({
  setting,
  environmentId,
}: {
  setting: Pick<FollowSetting, "environmentIds" | "includeUnscoped">;
  environmentId: string | null | undefined;
}): boolean {
  if (environmentId === undefined) return true;
  const ids = setting.environmentIds;
  if (ids === null || ids === undefined) return true;
  if (environmentId === null) return setting.includeUnscoped !== false;
  return ids.includes(environmentId);
}

export function meetsImportance({
  importance,
  minImportance,
}: {
  importance: FollowImportance;
  minImportance: FollowImportance;
}): boolean {
  return IMPORTANCE_RANK[importance] >= IMPORTANCE_RANK[minImportance];
}

/**
 * The parent graph a decision walks. `parentsOf` returns a node's parents;
 * a node with none hangs under "everything" (which has no parents).
 */
export interface FollowGraph {
  parentsOf(ref: FollowRef): readonly FollowRef[];
}

export type FollowDecision =
  | { result: "deliver"; at: FollowRef }
  | { result: "blocked"; at: FollowRef }
  | { result: "none" };

const MAX_DEPTH = 8;

/**
 * Decide, for ONE user, ONE alert type and ONE subject, whether a
 * notification reaches them. Walks every path from the subject up to
 * "everything"; on each path the NEAREST setting covering the notification
 * (its alert type AND its environment) decides it (a mute or a follow below
 * the importance floor blocks the path, a follow delivers). Settings that do
 * not cover it are transparent: an environment-narrowed follow neither
 * delivers nor blocks other environments. Delivers when ANY path delivers.
 */
export function decideFollow({
  subject,
  graph,
  settingOf,
  alertTypeId,
  importance,
  environmentId,
}: {
  subject: FollowRef;
  graph: FollowGraph;
  settingOf: (ref: FollowRef) => FollowSetting | undefined;
  alertTypeId: string;
  /** Omit to ignore importance (the Follow button shows coverage). */
  importance?: FollowImportance;
  /**
   * The notification's environment (null = not tied to one). Omit to ignore
   * environments (the Follow button's coverage view).
   */
  environmentId?: string | null;
}): FollowDecision {
  const memo = new Map<string, FollowDecision>();
  const visit = (node: FollowRef, depth: number): FollowDecision => {
    const key = refKey(node);
    const known = memo.get(key);
    if (known) return known;
    memo.set(key, { result: "none" }); // cycle guard
    const setting = settingOf(node);
    let decision: FollowDecision = { result: "none" };
    if (
      setting &&
      coversAlertType({ setting, alertTypeId }) &&
      coversEnvironment({ setting, environmentId })
    ) {
      const delivers =
        setting.mode === "follow" &&
        (importance === undefined ||
          meetsImportance({ importance, minImportance: setting.minImportance }));
      decision = { result: delivers ? "deliver" : "blocked", at: node };
    } else if (!isEverything(node) && depth < MAX_DEPTH) {
      const parents = graph.parentsOf(node);
      const next = parents.length > 0 ? parents : [FOLLOW_EVERYTHING];
      let blocked: FollowDecision | undefined;
      for (const parent of next) {
        const sub = visit(parent, depth + 1);
        if (sub.result === "deliver") {
          decision = sub;
          break;
        }
        if (sub.result === "blocked" && !blocked) blocked = sub;
      }
      if (decision.result === "none" && blocked) decision = blocked;
    }
    memo.set(key, decision);
    return decision;
  };
  return visit(subject, 0);
}

/**
 * Every node reachable upward from the subjects (subjects included, plus
 * "everything"), for loading the settings a decision may read.
 */
export function followClosure({
  subjects,
  graph,
}: {
  subjects: readonly FollowRef[];
  graph: FollowGraph;
}): FollowRef[] {
  const seen = new Map<string, FollowRef>();
  let frontier: FollowRef[] = [...subjects];
  for (let depth = 0; depth <= MAX_DEPTH && frontier.length > 0; depth++) {
    const next: FollowRef[] = [];
    for (const node of frontier) {
      const key = refKey(node);
      if (seen.has(key)) continue;
      seen.set(key, node);
      next.push(...graph.parentsOf(node));
    }
    frontier = next;
  }
  seen.set(refKey(FOLLOW_EVERYTHING), FOLLOW_EVERYTHING);
  return [...seen.values()];
}

/** The Follow button's summary of a resource's state. */
export type FollowButtonStatus =
  | { kind: "following" }
  | { kind: "muted" }
  | { kind: "inherited"; via: FollowRef & { label: string } }
  | { kind: "off" };

export function followButtonStatus({ state }: { state: FollowState }): FollowButtonStatus {
  if (state.direct?.mode === "follow") return { kind: "following" };
  // A mute of some alert types still lets the rest through a parent: the
  // resource is muted only when nothing reaches the user.
  const inherited = state.alertTypes.find((t) => t.state === "following" && t.via);
  if (inherited?.via) return { kind: "inherited", via: inherited.via };
  if (state.direct?.mode === "mute") return { kind: "muted" };
  return { kind: "off" };
}
