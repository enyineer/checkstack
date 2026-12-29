import {
  defineTrigger,
  type RunAsAccess,
} from "@checkstack/automation-backend-api";
import { catalogAccess } from "@checkstack/catalog-common";
import {
  sloAccess,
  sloHooks,
  sloWeeklyDigestGeneratedPayloadSchema,
} from "@checkstack/slo-common";
import { SLO_TRIGGER_IDS } from "./trigger-ids";

interface Performer {
  systemId?: string;
  objectiveId?: string;
}

/** The performers whose system and objective the service account may read. */
async function readablePerformers<T extends Performer>({
  performers,
  runAsAccess,
}: {
  performers: T[];
  runAsAccess: RunAsAccess;
}): Promise<T[]> {
  const idsOf = (key: keyof Performer) =>
    performers.flatMap((performer) => performer[key] ?? []);
  const [systems, objectives] = await Promise.all([
    runAsAccess.accessibleIds({
      rule: catalogAccess.system.read,
      ids: idsOf("systemId"),
    }),
    runAsAccess.accessibleIds({
      rule: sloAccess.slo.read,
      ids: idsOf("objectiveId"),
    }),
  ]);
  // A digest from before the ids were part of it cannot be checked: left out.
  return performers.filter(
    ({ systemId, objectiveId }) =>
      systemId !== undefined &&
      objectiveId !== undefined &&
      systems.has(systemId) &&
      objectives.has(objectiveId),
  );
}

/**
 * The weekly digest covers every objective, so the service account needs the
 * global read rule, like the followers of the digest notification. Systems and
 * objectives private to a team it is not in are left out of the lists; the
 * counts name nobody and stay complete.
 */
export const sloWeeklyDigestTrigger = defineTrigger({
  id: SLO_TRIGGER_IDS.weeklyDigest,
  label: "SLO weekly digest",
  description:
    "Weekly summary of SLO performance across all systems (Monday 09:00 UTC)",
  category: "SLO",
  payloadSchema: sloWeeklyDigestGeneratedPayloadSchema,
  hook: sloHooks.weeklyDigestGenerated,
  requiredAccessRules: [sloAccess.slo.read],
  visiblePayload: async ({ payload, runAsAccess }) => ({
    ...payload,
    topPerformers: await readablePerformers({
      performers: payload.topPerformers,
      runAsAccess,
    }),
    worstPerformers: await readablePerformers({
      performers: payload.worstPerformers,
      runAsAccess,
    }),
  }),
});
