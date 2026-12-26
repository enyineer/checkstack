import { onboardSession } from "./client.ts";
import { seedDashboardWall } from "./dashboards.ts";
import { seedEntities } from "./entities.ts";
import { seedHistory } from "./history.ts";
import { desc, eq } from "drizzle-orm";
import { seedAiChat, AI_CHAT_TITLE } from "./ai-chat.ts";
import { seedHomeFollowUps } from "./home-strip.ts";
import { seedNotificationInbox } from "./notifications-inbox.ts";
import { createSeedDb, schema } from "./db.ts";
import { ADMIN } from "../config.ts";
import { seedOncall } from "./oncall.ts";
import { seedRelease, type ReleaseHandle } from "./release.ts";
import type { SatelliteCredentials, SeedRefs } from "./types.ts";

/**
 * Seed the running instance end to end: create every entity through the API,
 * then write the historic time-series straight into the database. Returns the
 * ids the capturer needs for deep-link routes and the credentials a real
 * satellite agent connects with.
 */
export async function seed({
  databaseUrl,
  release = false,
}: {
  databaseUrl: string;
  /** Also seed the extra data the release shots need (signals, Backstage, ...). */
  release?: boolean;
}): Promise<{
  refs: SeedRefs;
  satellite: SatelliteCredentials;
  releaseHandle?: ReleaseHandle;
}> {
   
  console.log("  onboarding admin + creating entities...");
  const { client, cookie } = await onboardSession();
  const result = await seedEntities({ client });
  const wall = await seedDashboardWall({
    client,
    cookie,
    systemId: result.refs.systemId,
    paymentsSystemId:
      result.notificationSystems.find((s) => s.name === "payments-service")?.id ??
      result.refs.systemId,
  });

   
  console.log("  writing historic runs / aggregates / SLO / anomaly data...");
  const { db, close } = createSeedDb({ databaseUrl });
  try {
    await seedHistory({ db, checks: result.checks, slos: result.slos });
    await seedAiChat({
      db,
      userId: result.adminUserId,
      integrationId: result.aiIntegration.integrationId,
      model: result.aiIntegration.model,
      title: AI_CHAT_TITLE,
    });
    await seedNotificationInbox({
      db,
      userId: result.adminUserId,
      notificationSystems: result.notificationSystems,
    });

    // Checks were created DISABLED so no live probe was scheduled against the
    // fake hosts (which would crash the backend). Flip them on directly in the
    // DB so the UI shows enabled checks; scheduling only happens via the
    // create/enable RPC path, so a plain column update never enqueues a run.
    await db.update(schema.systemHealthChecks).set({ enabled: true });

    // The most-recent synthesized run for the flagship check, so the capturer
    // can deep-link the run-history detail into a run-selected state.
    const [latestRun] = await db
      .select({ id: schema.healthCheckRuns.id })
      .from(schema.healthCheckRuns)
      .where(
        eq(schema.healthCheckRuns.configurationId, result.refs.configurationId),
      )
      .orderBy(desc(schema.healthCheckRuns.timestamp))
      .limit(1);
    if (!latestRun) {
      throw new Error("Seed invariant broken: no runs for the flagship check");
    }
    // Home's follow-ups (an acknowledged and a snoozed system), after the
    // history so their fingerprints match the final seeded problems.
    const paymentsId = result.notificationSystems.find(
      (s) => s.name === "payments-service",
    )?.id;
    await seedHomeFollowUps({
      cookie,
      acknowledgedSystemId: result.refs.systemId,
      snoozedSystemId: paymentsId ?? result.refs.systemId,
    });
    // On-call last: its schedules, policies and pages refer to the systems,
    // teams and AI connection created above.
    console.log("  seeding on-call: people, schedules, policies, pages...");
    // The demo people sign up themselves, which a new installation does not allow.
    await client.auth.setRegistrationStatus({ allowRegistration: true });
    await seedOncall({
      client,
      adminUserId: result.adminUserId,
      adminName: ADMIN.name,
      aiIntegration: result.aiIntegration,
      databaseUrl,
    });
    const releaseHandle = release ? await seedRelease({ client }) : undefined;
    return {
      refs: { ...result.refs, ...wall, historyRunId: latestRun.id },
      satellite: result.satellite,
      releaseHandle,
    };
  } finally {
    await close();
  }
}
