import {
  createCollapseKeyBuilder,
  createSubjectKindBuilder,
  createSubscriptionFactory,
  defineNotificationTarget,
} from "@checkstack/notification-common";
import { pluginMetadata } from "./plugin-metadata";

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
 * resource on boot; the SLO page mounts the subscription manager for it.
 */
export const sloDigestTarget = defineNotificationTarget<SloDigestResource>({
  pluginMetadata,
  localId: "digest",
  resourceKind: "slo-digest",
  keyOf: ({ key }) => key,
  labelOf: ({ label }) => label,
});

const { defineSubscription } = createSubscriptionFactory(pluginMetadata);

/**
 * The weekly SLO digest, delivered through the notification service so it
 * honours each subscriber's channels, quiet hours and digest schedule.
 */
export const sloDigestSubscription = defineSubscription({
  localId: "digest",
  target: sloDigestTarget,
  display: {
    title: "SLO digest",
    description:
      "A weekly summary of every SLO: how many are healthy, at risk or breaching, and the best and worst performers.",
    iconName: "Target",
  },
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
