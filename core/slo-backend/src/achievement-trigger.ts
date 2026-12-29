import { defineTrigger } from "@checkstack/automation-backend-api";
import { entityRef } from "@checkstack/automation-common";
import { catalogAccess, catalogResourceTypes } from "@checkstack/catalog-common";
import { AchievementTypeSchema, sloAccess, sloHooks } from "@checkstack/slo-common";
import { z } from "zod";
import { SLO_TRIGGER_IDS } from "./trigger-ids";

const sloAchievementUnlockedPayloadSchema = z.object({
  systemId: entityRef("catalog.system"),
  achievement: AchievementTypeSchema,
});

export const sloAchievementTrigger = defineTrigger({
  id: SLO_TRIGGER_IDS.achievementUnlocked,
  label: "SLO achievement unlocked",
  description:
    "Fired when a system unlocks a new reliability achievement",
  category: "SLO",
  payloadSchema: sloAchievementUnlockedPayloadSchema,
  hook: sloHooks.achievementUnlocked,
  // As on the system's achievements: the SLO rule or a role on the system.
  reads: ({ payload: p }) => [
    { rule: catalogAccess.system.read, ids: [p.systemId] },
    {
      rule: sloAccess.slo.read,
      ids: [p.systemId],
      parentType: catalogResourceTypes.system,
    },
  ],
  contextKey: ({ payload: p }) => p.systemId,
});
