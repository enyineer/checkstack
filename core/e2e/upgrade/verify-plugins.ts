/**
 * Asserts what an upgrade does to plugins somebody installed at runtime: their
 * data is never lost, a built-in plugin gets its id, the administrator is told
 * what to install, and a version for 1.0 continues where the old one stopped.
 */
import { z } from "zod";
import { createClient } from "./client";
import {
  CLASHING,
  CLASHING_MOVED,
  installPlugin,
  NOTES,
  NOTES_RENAMED,
  PLUGIN_CONFIG,
  PLUGIN_SECRETS,
  pluginState,
} from "./installed-plugins";
import { LDAP_CA } from "./seed-0.149";
import type { Stack } from "./stack";
import { eventually, expectThat, type Checks } from "./verify";

/** The same value whatever the order of its keys (Postgres sorts them). */
const same = ({ one, other }: { one: unknown; other: unknown }): boolean => Bun.deepEquals(one, other);

const rowOf = (plugin: { pluginId: string }): string => `from-${plugin.pluginId}`;

/** Which secret values the stored configs hold in the clear. */
async function clearSecrets({ stack, where }: { stack: Stack; where: string }): Promise<string[]> {
  const stored = await stack.sql({ text: `select data::text from plugin_configs where ${where}` });
  return [...PLUGIN_SECRETS, LDAP_CA].filter((value) => stored.includes(value));
}

export async function verifyPlugins({
  checks,
  baseUrl,
  otherPods = [],
  adminHeaders,
  stack,
  installedOn,
}: {
  checks: Checks;
  baseUrl: string;
  otherPods?: string[];
  adminHeaders: Record<string, string>;
  stack: Stack;
  /** A plugin made for a candidate keeps running; one made for 0.x cannot. */
  installedOn: "0.x" | "rc";
}): Promise<void> {
  const { check } = checks;
  const admin = createClient({ baseUrl, headers: adminHeaders });

  await check("the admin is told which installed plugins need a new version", async () => {
    const { entries } = z
      .object({ entries: z.array(z.object({ id: z.string() }).loose()) })
      .loose()
      .parse(await admin.call({ path: "updates/v1/getUpgradeSummary" }));
    expectThat(entries.some(({ id }) => id.endsWith(".installed-plugins-incompatible")), entries.map(({ id }) => id).join(" "));
    const events = JSON.stringify(await admin.call({ path: "pluginmanager/v1/listEvents", input: { pluginName: CLASHING.packageName } }));
    expectThat(events.includes("CSP106") || events.includes("built-in"), events.slice(0, 600));
  });
  await check("a built-in plugin runs under the id an installed one had", async () => {
    const providers = JSON.stringify(await admin.call({ path: "voice/v1/listProviders" }));
    expectThat(providers.includes("voice-sip"), providers.slice(0, 300));
  });

  if (installedOn === "rc") {
    await check("a plugin installed on the candidate keeps running, with its rows and every secret", async () => {
      const state = await pluginState({ client: admin, pluginId: NOTES.pluginId });
      expectThat(same({ one: state.notes, other: [rowOf(NOTES)] }), JSON.stringify(state.notes));
      expectThat(same({ one: state.config, other: PLUGIN_CONFIG }), JSON.stringify(state.config));
    });
    await check("the rows of the plugin that took a built-in id are still there", async () => {
      const kept = await stack.sql({ text: `select id from plugin_voice.acme_notes` });
      expectThat(kept === rowOf(CLASHING), kept);
    });
  }

  const continues = ({ plugin, from }: { plugin: typeof NOTES_RENAMED; from: { pluginId: string } }): Promise<void> =>
    check(`${plugin.packageName} for 1.0 continues with the data of ${from.pluginId}`, async () => {
      await installPlugin({ admin, plugin });
      for (const pod of [baseUrl, ...otherPods]) {
        await eventually({
          what: `the rows and the config on ${pod}`,
          check: async () => {
            const state = await pluginState({ client: admin.at({ baseUrl: pod }), pluginId: plugin.pluginId });
            expectThat(same({ one: state.notes, other: [rowOf(from)] }), JSON.stringify(state.notes));
            expectThat(same({ one: state.config, other: PLUGIN_CONFIG }), JSON.stringify(state.config));
            return true;
          },
        });
      }
      await pluginState({ client: admin, pluginId: plugin.pluginId, config: PLUGIN_CONFIG });
      const clear = await clearSecrets({ stack, where: `plugin_id = '${plugin.pluginId}'` });
      expectThat(clear.length === 0, `saved in the clear: ${clear.join(", ")}`);
      const state = await pluginState({ client: admin, pluginId: plugin.pluginId, add: "written-by-1.0" });
      expectThat(same({ one: state.config, other: PLUGIN_CONFIG }), "the save changed the config");
    });
  await continues({ plugin: NOTES_RENAMED, from: NOTES });
  // On a candidate both lived in one schema and cannot be told apart.
  if (installedOn === "0.x") await continues({ plugin: CLASHING_MOVED, from: CLASHING });
}
