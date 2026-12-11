import {
  createCollapseKeyBuilder,
  createSubjectKindBuilder,
  createAlertTypeFactory,
  defineNotificationTarget,
} from "@checkstack/notification-common";
import { pluginMetadata } from "./plugin-metadata";
import { sloRoutes } from "./routes";
import { resolveRoute } from "@checkstack/common";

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
  pluginMetadata,
  localId: "digest",
  resourceKind: "slo-digest",
  keyOf: ({ key }: SloDigestResource) => key,
  labelOf: ({ label }) => label,
  linkOf: () => resolveRoute(sloRoutes.routes.overview),
});

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

export const sloDigestAlertType = defineAlertType({
  localId: "digest",
  about: [sloDigestTarget],
  display: {
    title: "SLO digest",
    description: "A weekly summary of every SLO.",
    iconName: "Target",
  },
  replacesSpecLocalIds: ["digest"],
});

/** Collapse key for the digest: each week's digest replaces the previous one. */
export const sloDigestCollapseKey = createCollapseKeyBuilder(
  pluginMetadata,
  "digest",
);

/** Names the digest a notification is about (the "All SLOs" resource). */
export const createSloDigestSubject = createSubjectKindBuilder(
  pluginMetadata,
  "digest",
);
