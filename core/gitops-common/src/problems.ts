import { z } from "zod";
import { resolveRoute, Versioned } from "@checkstack/common";
import {
  createAlertTypeFactory,
  createCollapseKeyBuilder,
  createSubjectKindBuilder,
  defineNotificationTarget,
} from "@checkstack/notification-common";
import { defineProblemKind } from "@checkstack/problems-common";
import { pluginMetadata } from "./plugin-metadata";
import { gitopsAccess } from "./access";
import { gitopsRoutes } from "./routes";

/** Recovery time of a provider sync (one default sync interval). */
export const GITOPS_SYNC_DEFAULT_RECOVERY_MS = 15 * 60_000;

/**
 * "GitOps sync failing": a provider could not be read (auth, network, a
 * removed repository), so changes in Git silently stop reaching Checkstack.
 * Recovers one sync interval after the next successful sync. Admin-only: GitOps
 * provider readers see it and hear about it without a follow.
 */
export const gitopsSyncFailingProblem = defineProblemKind({
  plugin: pluginMetadata,
  localId: "sync-failing",
  label: "GitOps sync failing",
  description: "A GitOps provider could not be synced, so changes in Git do not reach Checkstack.",
  icon: "GitBranch",
  key: new Versioned({ version: 1, schema: z.object({ providerId: z.string() }) }),
  evidence: new Versioned({ version: 1, schema: z.object({
    providerType: z.string(),
    /** The provider type's display name ("GitHub"); absent on problems opened before it was recorded. */
    typeLabel: z.string().optional(),
    target: z.string(),
    syncIntervalSeconds: z.number().int(),
    lastSyncError: z.string().nullable(),
  }) }),
  gate: { by: "rule", rule: gitopsAccess.provider.read },
  gateId: (key) => key.providerId,
  recovery: { defaultMs: GITOPS_SYNC_DEFAULT_RECOVERY_MS },
  defaultFollowers: "gate-rule-holders",
});

/** A GitOps provider as a followable notification resource. */
export interface GitopsProviderFollowResource {
  providerId: string;
  label: string;
}

/** GitOps providers as a follow target. */
export const gitopsProviderTarget = defineNotificationTarget({
  pluginMetadata,
  localId: "provider",
  resourceKind: "gitops-provider",
  keyOf: ({ providerId }: GitopsProviderFollowResource) => providerId,
  labelOf: ({ label }) => label,
  linkOf: () => resolveRoute(gitopsRoutes.routes.home),
});

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

export const gitopsSyncHealthAlertType = defineAlertType({
  localId: "sync-health",
  about: [gitopsProviderTarget],
  display: {
    title: "GitOps sync health",
    description: "A GitOps provider failing to sync and recovering.",
    iconName: "GitBranch",
  },
});

/** Names the provider a notification is about. */
export const createGitopsProviderSubject = createSubjectKindBuilder(pluginMetadata, "provider");

/** One thread per provider. */
export const gitopsProviderCollapseKey = createCollapseKeyBuilder(pluginMetadata, "provider");
