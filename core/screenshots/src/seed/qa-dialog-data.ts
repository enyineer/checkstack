import { queryRows } from "./pg-rows.ts";
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import type { CheckstackClient } from "@checkstack/sdk";

/**
 * Records some confirmations and popovers need to be reachable: a pending
 * sign-in link request, connected OAuth apps, an orphaned GitOps entity, a
 * notification about many systems, push URLs and pins for everyone. Each part
 * is written once.
 */

const DAY = 86_400_000;

type Row = Record<string, unknown>;

export async function ensureDialogData({ client, databaseUrl }: { client: CheckstackClient; databaseUrl: string }): Promise<void> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const rows = (sql: string, params: unknown[] = []): Promise<Row[]> => queryRows<Row>({ pool, sql, params });
  const has = async (sql: string): Promise<boolean> => {
    const found = await rows(sql);
    return found.length > 0;
  };
  const part = async (name: string, run: () => Promise<void>): Promise<void> => {
    try {
      await run();
    } catch (error) {
      console.warn(`  dialog data "${name}" failed: ${String(error).slice(0, 240)}`);
    }
  };
  const user = async (email: string): Promise<string> => {
    const [found] = await rows(`select id from plugin_auth."user" where email = $1`, [email]);
    if (found === undefined) throw new Error(`The seed has no user ${email}.`);
    return String(found.id);
  };
  try {
    const alex = await user("alex@acme.dev");
    await part("link requests", async () => {
      if (await has(`select 1 from plugin_auth.auth_account_link_requests limit 1`)) return;
      for (const [email, name, provider, account] of [["priya@acme.dev", "Priya Nair", "github", "48210377"], ["nora@acme.dev", "Nora Haddad", "saml", "nora.haddad@acme.dev"]] as const) {
        await pool.query(
          `insert into plugin_auth.auth_account_link_requests (id, provider_id, account_id, asserted_email, asserted_name, target_user_id, status, created_at, updated_at, expires_at) values ($1,$2,$3,$4,$5,$6,'pending',now() - interval '3 hours',now() - interval '3 hours',$7)`,
          [crypto.randomUUID(), provider, account, email, name, await user(email), new Date(Date.now() + 7 * DAY)],
        );
      }
    });
    await part("OAuth clients", async () => {
      if (await has(`select 1 from plugin_auth.oauth_client limit 1`)) return;
      for (const [name, uri] of [["Claude Code", "http://localhost:53682/callback"], ["Cursor", "cursor://anysphere.cursor-mcp/oauth/callback"]] as const) {
        const clientId = randomBytes(16).toString("hex");
        await pool.query(
          `insert into plugin_auth.oauth_client (id, client_id, name, redirect_uris, scopes, grant_types, response_types, token_endpoint_auth_method, require_pkce, disabled, created_at, updated_at) values ($1,$2,$3,$4,$5,$6,$7,'none',true,false,now() - interval '9 days',now())`,
          [crypto.randomUUID(), clientId, name, [uri], ["openid", "profile", "offline_access"], ["authorization_code", "refresh_token"], ["code"]],
        );
      }
    });
    await part("AI tools turned on", async () => {
      const settings = await client.auth.getMcpOAuthSettings();
      if (!settings.enabled) await client.auth.setMcpOAuthSettings({ ...settings, enabled: true });
    });
    await part("orphaned GitOps entity", async () => {
      if (await has(`select 1 from plugin_gitops.provenance where status = 'orphaned'`)) return;
      const [system] = await rows(`select id from plugin_catalog.systems where name = 'Bulk service 01'`);
      const [provider] = await rows(`select id, target from plugin_gitops.providers where type = 'gitops-github.github'`);
      if (!system || !provider) return;
      await pool.query(
        `insert into plugin_gitops.provenance (id, api_version, namespace, kind, entity_name, entity_title, entity_id, provider_id, repository, file_path, last_sync_hash, status, last_synced_at) values ($1,'checkstack.dev/v1','checkstack.dev','System','bulk-service-01','Bulk service 01',$2,$3,$4,'systems/bulk-service-01.yaml',$5,'orphaned',now() - interval '2 days')`,
        [crypto.randomUUID(), system.id, provider.id, provider.target, createHash("sha256").update("qa").digest("hex")],
      );
    });
    await part("notification about many systems", async () => {
      const title = "Edge network degraded: 9 systems are affected";
      if (await has(`select 1 from plugin_notification.notifications where title = '${title}'`)) return;
      const systems = await rows(`select id, name from plugin_catalog.systems where name not like 'Bulk%' and length(name) < 40 order by name limit 9`);
      await pool.query(
        `insert into plugin_notification.notifications (user_id, title, body, importance, subjects, created_at) values ($1,$2,'Requests through the edge network are slow. The systems below report errors.','warning',$3,now())`,
        [alex, title, JSON.stringify(systems.map((s, i) => ({ kind: "catalog.system", id: s.id, name: s.name, url: `/systems/${String(s.id)}`, status: i % 3 === 0 ? "unhealthy" : "degraded" })))],
      );
    });
    await part("push URLs", async () => {
      // The per-system sheet of a push check: one URL in use (production), one never created.
      const [assigned] = await rows(`select a.configuration_id, a.system_id, s.name from plugin_healthcheck.system_health_checks a join plugin_healthcheck.health_check_configurations c on c.id = a.configuration_id join plugin_catalog.systems s on s.id = a.system_id where c.strategy_id = 'healthcheck-push.push' limit 1`);
      const environments = await client.catalog.listEnvironments();
      const production = environments.find((e) => e.name === "production");
      if (!assigned || !production) return;
      const existing = await rows(`select 1 from "plugin_healthcheck-push".push_endpoints where environment_id = $1 limit 1`, [production.id]);
    if (existing.length > 0) return;
      await pool.query(
        `insert into "plugin_healthcheck-push".push_endpoints (configuration_id, system_id, environment_id, token_hash, last_ping_at, last_ping_status, claimed_at) values ($1,$2,$3,$4,now() - interval '5 hours','success',now() - interval '20 days')`,
        [assigned.configuration_id, assigned.system_id, production.id, createHash("sha256").update(randomBytes(32)).digest("hex")],
      );
    });
    await part("a log pattern written by a person", async () => {
      const [stream] = await rows(`select id from plugin_logstream.log_streams limit 1`);
      if (!stream || (await has(`select 1 from plugin_logstream.log_patterns where origin = 'user' limit 1`))) return;
      await client.logstream.createPattern({ streamId: String(stream.id), template: "upstream timeout calling <service> after <ms>ms" });
    });
    await part("a second call flow", async () => {
      const { flows } = await client.voice.listCallFlows();
      if (flows.some((f) => f.name === "Weekend alert call")) return;
      const template = flows.find((f) => f.isDefault) ?? flows[0];
      if (!template) return;
      const { graph } = await client.voice.getCallFlow({ id: template.id });
      await client.voice.createCallFlow({ name: "Weekend alert call", graph });
    });
    await part("Backstage as a personal channel", async () => {
      await client.notification.updateDeliveryStrategy({ strategyId: "notification-backstage.backstage", enabled: true });
    });
    await part("an assistant skill of the team", async () => {
      const skills = await client.ai.listSkills({});
      if (skills.skills.some((s) => s.source === "user")) return;
      await client.ai.createSkill({
        name: "Write an incident update for customers",
        description: "Turns the notes of an incident into two short sentences without technical words.",
        targets: ["chat"],
        systemPrompt: "Write for customers. Say what does not work, since when, and when the next update comes. Never name a server.",
        promptTemplate: "Write a customer update for this incident:",
        tags: ["incidents"],
      });
    });
    await part("stored files", async () => {
      if (await has(`select 1 from plugin_storage.storage_object limit 1`)) return;
      for (const [index, size] of [18_432, 22_016, 15_872, 30_208].entries()) {
        await pool.query(
          `insert into plugin_storage.storage_object (namespace, sha256, size, content_type, adapter_id) values ('voice-tts-clips', $1, $2, 'audio/wav', 'storage-local.local')`,
          [createHash("sha256").update(`qa-clip-${index}`).digest("hex"), size],
        );
      }
    });
    await part("pins for everyone", async () => {
      const { dashboards } = (await client.dashboards.listDashboards({})) as { dashboards: { id: string; title: string }[] };
      const pinned = dashboards.find((d) => d.title === "Production overview") ?? dashboards[0];
      if (pinned) await client.dashboards.setGlobalHomePins({ dashboardIds: [pinned.id] } as never);
    });
  } finally {
    await pool.end();
  }
}
