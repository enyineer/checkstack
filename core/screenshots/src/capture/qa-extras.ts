import pg from "pg";
import type { CheckstackClient } from "@checkstack/sdk";
import { ensureDialogData } from "../seed/qa-dialog-data.ts";
import { ensureLiveWorld } from "../seed/qa-live.ts";
import { ensureBrandPage, ensurePublicMaintenances, ensureSeriesDashboard } from "../seed/qa-surfaces.ts";
import { seedTeamChannel } from "../seed/qa.ts";

/** Slug of the second public status page, the one that accepts email subscriptions. */
export const SUBSCRIBE_PAGE_SLUG = "acme-subscribe";

/** A published status page with the subscribe form on (the main demo page has it off). */
export async function ensureSubscribePage({ client }: { client: CheckstackClient }): Promise<void> {
  const { pages } = await client.statuspage.listStatusPages();
  if (pages.some((p) => p.slug === SUBSCRIBE_PAGE_SLUG)) return;
  const { systems } = await client.catalog.listSystems();
  const picked = systems.filter((s) => ["checkout-api", "payments-service", "web-storefront", "search-service"].includes(s.name));
  const systemIds = picked.map((s) => s.id);
  const page = await client.statuspage.createStatusPage({ title: "Acme status (with subscriptions)", slug: SUBSCRIBE_PAGE_SLUG });
  await client.statuspage.updateStatusPage({
    id: page.id,
    visibility: "public",
    emailSubscriptionsEnabled: true,
    draftLayout: [
      { id: crypto.randomUUID(), type: "statuspage.banner", config: { systemIds } },
      { id: crypto.randomUUID(), type: "statuspage.incidents", label: "Incidents", config: { systemIds, includePast: true, pastMaxAgeDays: 14 } },
      { id: crypto.randomUUID(), type: "statuspage.systemHealth", label: "Services", config: { items: picked.map((s) => ({ systemId: s.id, label: s.name })), showUptime: true } },
    ],
  } as never);
  await client.statuspage.publishStatusPage({ id: page.id });
}

/**
 * Three automation runs tied to checkout-api (copies of existing runs with the
 * system as their context key), so the system hub's Automations tab appears.
 */
export async function ensureSystemAutomationRuns({ databaseUrl }: { databaseUrl: string }): Promise<void> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    const found = await pool.query(`select id from plugin_catalog.systems where name='checkout-api'`);
    const sys = found.rows[0]?.id as string | undefined;
    if (!sys) return;
    const counted = await pool.query(`select count(*)::int as n from plugin_automation.automation_runs where context_key=$1`, [sys]);
    if ((counted.rows[0]?.n as number) > 0) return;
    await pool.query(
      `insert into plugin_automation.automation_runs (id, automation_id, trigger_id, trigger_event_id, trigger_payload, context_key, status, error_message, started_at, finished_at, subject, trigger_payload_version)
       select gen_random_uuid()::text, automation_id, trigger_id, trigger_event_id || '-sys', trigger_payload, $1, status, error_message, started_at, finished_at, subject, trigger_payload_version
       from plugin_automation.automation_runs order by started_at desc limit 4`,
      [sys],
    );
  } finally {
    await pool.end();
  }
}

/** Assistant memories (one personal, one tied to checkout-api) so the memory list and the system memory sheet have rows. */
export async function ensureMemories({ databaseUrl }: { databaseUrl: string }): Promise<void> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    const user = await pool.query(`select id from plugin_auth."user" where email like 'alex%' limit 1`);
    const owner = user.rows[0]?.id as string | undefined;
    const sys = await pool.query(`select id from plugin_catalog.systems where name='checkout-api'`);
    const systemId = sys.rows[0]?.id as string | undefined;
    const counted = await pool.query(`select count(*)::int as n from plugin_ai.ai_memory`);
    if (!owner || (counted.rows[0]?.n as number) > 0) return;
    const rows: [string, string | null, string, string, boolean][] = [
      ["user", null, "Answer in short bullet points", "I prefer short bullet points over long paragraphs when summarizing incidents.", true],
      ["user", null, "On-call rotation", "The payments team rotates on-call every Monday at 09:00 Berlin time.", false],
      ["system", systemId ?? null, "checkout-api deploys", "checkout-api deploys on Tuesdays and Thursdays; a 5xx spike right after a deploy usually means a bad rollout.", false],
    ];
    for (const [scope, sid, hint, content, always] of rows) {
      await pool.query(
        `insert into plugin_ai.ai_memory (id, owner_id, scope, system_id, recall_hint, content, always_inject) values (gen_random_uuid()::text, $1, $2::plugin_ai.ai_memory_scope, $3, $4, $5, $6)`,
        [owner, scope, sid, hint, content, always],
      );
    }
  } finally {
    await pool.end();
  }
}

/** Everything the QA set needs beyond the base seed; safe to call repeatedly. */
export async function ensureQaExtras({ client, databaseUrl }: { client: CheckstackClient; databaseUrl: string }): Promise<void> {
  await seedTeamChannel({ client }).catch(() => {});
  await ensureSubscribePage({ client }).catch((error: unknown) => console.warn(`  subscribe page seed failed: ${String(error).slice(0, 200)}`));
  await ensureMemories({ databaseUrl }).catch((error: unknown) => console.warn(`  memory seed failed: ${String(error).slice(0, 200)}`));
  await ensureSystemAutomationRuns({ databaseUrl }).catch((error: unknown) => console.warn(`  automation runs seed failed: ${String(error).slice(0, 200)}`));
  await ensureLiveWorld({ client, databaseUrl }).catch((error: unknown) => console.warn(`  live world seed failed: ${String(error).slice(0, 300)}`));
  await ensureDialogData({ client, databaseUrl }).catch((error: unknown) => console.warn(`  dialog data seed failed: ${String(error).slice(0, 200)}`));
  await ensureSeriesDashboard({ client }).catch((error: unknown) => console.warn(`  chart dashboard seed failed: ${String(error).slice(0, 300)}`));
  await ensurePublicMaintenances({ client }).catch((error: unknown) => console.warn(`  public maintenance seed failed: ${String(error).slice(0, 300)}`));
  await ensureBrandPage({ client }).catch((error: unknown) => console.warn(`  branded status page seed failed: ${String(error).slice(0, 300)}`));
}
