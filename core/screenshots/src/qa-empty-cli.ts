import { readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { bootBackend } from "./boot.ts";
import { REPO_ROOT } from "./config.ts";
import { createRunner, type QaEntry } from "./capture/qa-shoot.ts";
import { onboardSession } from "./seed/client.ts";

/**
 * Empty-state capture: a second backend on a fresh database (only the onboarded
 * admin). Run with CHECKSTACK_SHOTS_PORT=3201 SHOTS_INSTANCE_NAMESPACE=shots-empty
 * next to a held `SHOTS_SET=qa` instance, which supplies the Postgres container.
 */
const hold = JSON.parse(await readFile(path.join(REPO_ROOT, ".screenshots", "hold.json"), "utf8")) as { databaseUrl: string };
const admin = new pg.Client({ connectionString: hold.databaseUrl });
await admin.connect();
await admin.query("drop database if exists checkstack_empty");
await admin.query("create database checkstack_empty");
const emptyUrl = hold.databaseUrl.replace(/\/[^/]+$/, "/checkstack_empty");
const backend = await bootBackend({ databaseUrl: emptyUrl });
try {
  const early = await createRunner({});
  await early.shoot([{ area: "09-empty-states", name: "auth-onboarding", route: "/auth/onboarding", state: "First-run onboarding on a fresh instance (before the admin exists)", who: "anon", variants: ["desktop", "phone"] }]);
  await early.close();
  await onboardSession();
  const area = "09-empty-states";
  const pages: [string, string][] = [
    ["home", "/"], ["systems", "/systems"], ["groups", "/systems/groups"], ["environments", "/systems/environments"],
    ["dependency-map", "/systems/map"], ["monitors", "/monitors"], ["health-checks", "/health-checks"], ["problems", "/problems"],
    ["incidents", "/incidents"], ["maintenance", "/maintenance"], ["slos", "/slos"], ["anomalies", "/anomalies"],
    ["signals", "/signals"], ["explore", "/explore"], ["dashboards", "/dashboards"], ["status-pages", "/status-pages"],
    ["automations", "/automations"], ["automation-runs", "/automations/runs"], ["assistant", "/assistant"],
    ["oncall-schedules", "/oncall"], ["oncall-policies", "/oncall/policies"], ["oncall-pages", "/oncall/pages"],
    ["notifications", "/notifications"], ["settings-integrations", "/settings/integrations"],
    ["settings-notifications", "/settings/notifications"], ["settings-satellites", "/settings/satellites"],
    ["settings-secrets", "/settings/secrets"], ["settings-script-packages", "/settings/script-packages"],
    ["settings-telemetry", "/settings/telemetry"], ["settings-gitops", "/settings/gitops"],
    ["settings-voice", "/settings/voice"], ["settings-access-teams", "/settings/access/teams"],
    ["settings-access-applications", "/settings/access/applications"], ["settings-announcements", "/settings/announcements"],
    ["settings-wall-links", "/settings/wall-links"], ["settings-embeds", "/settings/embeds"], ["settings-api-tokens", "/settings/api-tokens"],
  ];
  const entries: QaEntry[] = pages.map(([name, route]) => ({ area, name: `empty-${name}`, route, state: `Fresh instance: ${route}`, variants: ["desktop", "phone"] as const }));
  const runner = await createRunner({});
  try { await runner.shoot(entries); } finally { await runner.close(); }
} finally {
  await backend.stop();
  await admin.query("drop database if exists checkstack_empty with (force)");
  await admin.end();
}
