import { defineFieldKind } from "@checkstack/common";
import { z } from "zod";

import { canonicalBackstageRef } from "./entity-ref";
import { pluginMetadata } from "./plugin-metadata";

/**
 * The two provider settings that point at Checkstack teams. Both store team ids
 * and are edited with a team picker (`backstage-frontend` draws them), so nobody
 * ever types an id.
 */

/** One Checkstack team, stored as its id. */
export const backstageTeamKind = defineFieldKind({
  plugin: pluginMetadata,
  id: "team",
  valueSchema: z.string().max(128),
  fallback: "text",
});

/** Backstage groups and the Checkstack team each belongs to: group ref -> team id. */
export const backstageGroupTeamsKind = defineFieldKind({
  plugin: pluginMetadata,
  id: "group-teams",
  valueSchema: z.record(z.string(), z.string()),
  fallback: "json",
});

/**
 * The stable form of a Backstage group people may write short: `payments` and
 * `default/payments` both mean `group:default/payments`.
 */
export function normalizeGroupRef({ ref }: { ref: string }): string {
  return canonicalBackstageRef({ ref, kind: "group" });
}
