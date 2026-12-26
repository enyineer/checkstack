import path from "node:path";
import { Versioned, toJsonSchema } from "../core/common/src/index.ts";
import { vaultConfigForm } from "../plugins/secrets-backend-vault/src/vault-config-form.ts";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";

/**
 * Every connector config schema a person fills in, as the JSON Schema the
 * frontend receives (`toJsonSchema`): notification strategies (admin config,
 * per-user config, email layout, team and personal addresses), sign-in
 * strategies, integration providers' connection configs and secrets backends.
 * Collected from the plugins' real registrations, so a new connector is picked
 * up without editing a list.
 */

export interface ConnectorSchema {
  /** Stable key, e.g. `notification-slack.slack:config`. */
  key: string;
  schema: Record<string, unknown>;
}

const PROVIDER_PLUGINS = new Set([
  "integration-jira",
  "integration-teams",
  "integration-webex",
]);

function isVersioned(value: unknown): value is Versioned<unknown> {
  return value instanceof Versioned;
}

function isSchema(value: unknown): value is Parameters<typeof toJsonSchema>[0] {
  return typeof value === "object" && value !== null && "_zod" in value;
}

function push({
  out,
  key,
  value,
}: {
  out: ConnectorSchema[];
  key: string;
  value: unknown;
}): void {
  const schema = isVersioned(value) ? value.schema : value;
  if (isSchema(schema)) out.push({ key, schema: toJsonSchema(schema) });
}

/** Load every registration once and collect the connector schemas in scope. */
export async function collectConnectorSchemas(): Promise<ConnectorSchema[]> {
  const root = path.join(import.meta.dir, "..");
  const captured = await captureRegistrations({ root });
  const out: ConnectorSchema[] = [];
  for (const { pluginId, id, definition } of captured.definitions) {
    if (typeof definition !== "object" || definition === null) continue;
    const def = definition as Record<string, unknown>;
    const base = `${pluginId}.${id}`;
    if (pluginId.startsWith("notification-") && "contactResolution" in def) {
      push({ out, key: `${base}:config`, value: def.config });
      push({ out, key: `${base}:userConfig`, value: def.userConfig });
      push({ out, key: `${base}:layoutConfig`, value: def.layoutConfig });
      const team = def.team as Record<string, unknown> | undefined;
      push({ out, key: `${base}:team.address`, value: team?.address });
      const personal = def.personal as Record<string, unknown> | undefined;
      push({ out, key: `${base}:personal.address`, value: personal?.address });
    } else if (pluginId.startsWith("auth-") && "kind" in def && "config" in def) {
      // A sign-in strategy; the key keeps its historical `:configSchema` name.
      push({ out, key: `${base}:configSchema`, value: def.config });
    } else if (PROVIDER_PLUGINS.has(pluginId) && "getConnectionOptions" in def) {
      push({ out, key: `${base}:connection`, value: def.config });
    }
  }
  out.push({ key: "secrets-backend-vault.vault:config", schema: vaultConfigForm.toJsonSchema() });
  return out.toSorted((a, b) => a.key.localeCompare(b.key));
}

/** Keys that are presentation only: titles, help text and every `x-*` hint. */
const PRESENTATION_KEYS = new Set(["title", "description", "examples"]);

/**
 * The JSON Schema with every metadata key removed: what is left is the shape
 * of the stored data (types, optionality, enums, bounds, defaults, nesting).
 * A property literally named `title` is kept: only schema keywords are cut.
 */
export function stripPresentation({ node }: { node: unknown }): unknown {
  if (Array.isArray(node)) return node.map((item) => stripPresentation({ node: item }));
  if (typeof node !== "object" || node === null) return node;
  const record = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (PRESENTATION_KEYS.has(key) || key.startsWith("x-")) continue;
    if (key === "properties" && typeof value === "object" && value !== null) {
      // Property NAMES are data: keep them all, strip inside each property.
      out[key] = Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([name, child]) => [
          name,
          stripPresentation({ node: child }),
        ]),
      );
      continue;
    }
    out[key] = stripPresentation({ node: value });
  }
  return out;
}

/** Key -> data shape of every connector schema. */
export function connectorShapes({
  schemas,
}: {
  schemas: ConnectorSchema[];
}): Record<string, unknown> {
  return Object.fromEntries(
    schemas.map(({ key, schema }) => [key, stripPresentation({ node: schema })]),
  );
}
