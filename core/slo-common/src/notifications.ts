import {
  createCollapseKeyBuilder,
  createSubjectKindBuilder,
  defineAlertType,
  defineNotificationTarget,
} from "@checkstack/notification-common";
import { pluginMetadata } from "./plugin-metadata";
import { sloRoutes } from "./routes";
import { SLO_TIER_LABEL } from "./status-kind";
import { resolveRoute } from "@checkstack/common";
import { catalogSystemTarget } from "@checkstack/catalog-common";

/**
 * The one resource of the SLO digest target: the digest summarizes EVERY
 * objective, so there is a single subscribable "All SLOs" resource rather
 * than one per system.
 */
export interface SloDigestResource {
  key: string;
  label: string;
}

/** The single digest resource. Its key is persisted in notification groups. */
export const SLO_DIGEST_RESOURCE: SloDigestResource = {
  key: "all",
  label: "All SLOs",
};

/**
 * The "SLO digest" target type. slo-backend registers it and its single
 * resource on boot; the SLO page shows its Follow button.
 */
export const sloDigestTarget = defineNotificationTarget({
  plugin: pluginMetadata,
  id: "digest",
  resourceKind: "slo-digest",
  keyOf: ({ key }: SloDigestResource) => key,
  labelOf: ({ label }) => label,
  linkOf: () => resolveRoute(sloRoutes.routes.overview),
});

export const sloDigestAlertType = defineAlertType({
  plugin: pluginMetadata,
  id: "digest",
  about: [sloDigestTarget],
  display: {
    title: "SLO digest",
    description: "A weekly summary of every SLO.",
    iconName: "Target",
  },
  replacesSpecLocalIds: ["digest"],
});

/** Collapse key for the digest: each week's digest replaces the previous one. */
export const sloDigestCollapseKey = createCollapseKeyBuilder({ plugin: pluginMetadata, id: "digest" });

/**
 * "SLO missed": an objective's error budget is used up. About the objective's
 * system, so followers of the system (or its groups, or everything) hear it.
 */
export const sloBreachAlertType = defineAlertType({
  plugin: pluginMetadata,
  id: "breach",
  about: [catalogSystemTarget],
  display: {
    title: SLO_TIER_LABEL.breaching,
    description: "An SLO used up its allowed downtime, and when it is on target again.",
    iconName: "Target",
  },
});

/** Collapse key for breach notifications: one card per objective. */
export const sloBreachCollapseKey = createCollapseKeyBuilder({ plugin: pluginMetadata, id: "breach" });

/** Names the digest a notification is about (the "All SLOs" resource). */
export const createSloDigestSubject = createSubjectKindBuilder({ plugin: pluginMetadata, id: "digest" });
