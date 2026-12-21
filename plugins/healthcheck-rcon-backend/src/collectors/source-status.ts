import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
import { Versioned } from "@checkstack/backend-api";
import {
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  mergeAverage,
  mergeMinMax,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedMinMax,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultString,
} from "@checkstack/healthcheck-common";
import {
  rconTransportPlugin,
  type RconTransportClient,
} from "@checkstack/healthcheck-rcon-common";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const sourceStatusConfigSchema = z.object({});

export type SourceStatusConfig = z.infer<typeof sourceStatusConfigSchema>;

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const sourceStatusResultSchema = z.object({
  hostname: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Hostname",
    "x-anomaly-enabled": false,
  }).optional(),
  version: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Version",
    "x-anomaly-enabled": false,
  }).optional(),
  map: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Map",
    "x-anomaly-enabled": false,
  }).optional(),
  humanPlayers: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Human players",
    // Player population swings widely run to run with no stable baseline and
    // no good or bad direction. Chart only, do not alert.
    "x-anomaly-enabled": false,
    "x-chart-priority": 10,
  }),
  botPlayers: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Bot players",
    // Bot count is a near-constant echo of server configuration. A baseline
    // over a constant is meaningless. Chart only.
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
  maxPlayers: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Max players",
    // Slot limit is a static config echo, not a health signal. Chart only.
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
});

export type SourceStatusResult = z.infer<typeof sourceStatusResultSchema>;

// Aggregated result fields definition
const sourceStatusAggregatedFields = {
  avgHumanPlayers: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg human players",
    // Volatile player population, see the per-run human players field. Chart
    // only, do not alert.
    "x-anomaly-enabled": false,
    "x-chart-priority": 10,
  }),
  maxHumanPlayers: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Max human players",
    "x-anomaly-enabled": false,
    "x-chart-priority": 30,
  }),
};

// Type inferred from field definitions
export type SourceStatusAggregatedResult = InferAggregatedResult<
  typeof sourceStatusAggregatedFields
>;

// ============================================================================
// SOURCE STATUS COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const sourceStatusResultContract = defineCollectorResult({
  schema: sourceStatusResultSchema,
  assertable: {
    hostname: { label: "Hostname", symptom: "has an unexpected hostname", kind: "string" },
    version: { label: "Version", symptom: "runs an unexpected version", kind: "string" },
    map: { label: "Map", symptom: "runs an unexpected map", kind: "string" },
    humanPlayers: { label: "Human players", symptom: "has an unexpected number of human players", kind: "number" },
    botPlayers: { label: "Bot players", symptom: "has an unexpected number of bots", kind: "number" },
    maxPlayers: { label: "Max players", symptom: "has an unexpected player limit", kind: "number" },
  },
});

/**
 * Source engine (CS:GO/CS2) status collector.
 * Runs the "status" command and parses the response.
 *
 * Expected response format:
 * hostname: "Server Name"
 * version : X.X.X.X/X XXX...
 * map     : de_dust2
 * players : X humans, Y bots (Z max)
 */
export class SourceStatusCollector implements CollectorStrategy<
  RconTransportClient,
  SourceStatusConfig,
  SourceStatusResult,
  typeof sourceStatusAggregatedFields
> {
  id = "source-status";
  label = "Source server status";
  instanceNoun = { singular: "server status", plural: "server statuses" };
  description =
    "Get server status from Source engine games (CS:GO, CS2, etc.) via RCON";

  supportedPlugins = [rconTransportPlugin];
  allowMultiple = false;

  config = new Versioned({ version: 1, schema: sourceStatusConfigSchema });
  result = new Versioned({ version: 1, schema: sourceStatusResultSchema });
  resultContract = sourceStatusResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: sourceStatusAggregatedFields,
  });

  async execute({
    client,
  }: {
    config: SourceStatusConfig;
    client: RconTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<SourceStatusResult>> {
    const { response } = await client.exec("status");

    const parsed = this.parseStatusResponse(response);

    return {
      result: {
        hostname: parsed.hostname,
        version: parsed.version,
        map: parsed.map,
        humanPlayers: parsed.humanPlayers,
        botPlayers: parsed.botPlayers,
        maxPlayers: parsed.maxPlayers,
      },
    };
  }

  /**
   * Parse the Source engine "status" command response.
   */
  private parseStatusResponse(response: string): {
    hostname?: string;
    version?: string;
    map?: string;
    humanPlayers: number;
    botPlayers: number;
    maxPlayers: number;
  } {
    const lines = response.split("\n");
    let hostname: string | undefined;
    let version: string | undefined;
    let map: string | undefined;
    let humanPlayers = 0;
    let botPlayers = 0;
    let maxPlayers = 0;

    for (const line of lines) {
      const trimmedLine = line.trim();

      // Parse hostname: "Server Name" or hostname : "Server Name"
      const hostnameValue = parseHostnameValue({ line: trimmedLine });
      if (hostnameValue !== undefined) {
        hostname = hostnameValue;
        continue;
      }

      // Parse version : X.X.X.X/X XXX...
      // `\S` keeps the quantifiers disjoint; on a trimmed line it is the same
      // match as `\s*(.+)`.
      const versionMatch = trimmedLine.match(/^version\s*:\s*(\S.*)$/i);
      if (versionMatch) {
        version = versionMatch[1].trim();
        continue;
      }

      // Parse map : de_dust2
      const mapMatch = trimmedLine.match(/^map\s*:\s*(\S+)/i);
      if (mapMatch) {
        map = mapMatch[1].trim();
        continue;
      }

      // Parse players : X humans, Y bots (Z max)
      const playersMatch = trimmedLine.match(
        /^players\s*:\s*(\d+)\s*humans?,\s*(\d+)\s*bots?\s*\((\d+)\s*max\)/i,
      );
      if (playersMatch) {
        humanPlayers = Number.parseInt(playersMatch[1], 10);
        botPlayers = Number.parseInt(playersMatch[2], 10);
        maxPlayers = Number.parseInt(playersMatch[3], 10);
        continue;
      }
    }

    return { hostname, version, map, humanPlayers, botPlayers, maxPlayers };
  }

  mergeResult(
    { existing, run }: { existing: SourceStatusAggregatedResult | undefined; run: HealthCheckRunForAggregation<SourceStatusResult> },
  ): SourceStatusAggregatedResult {
    const metadata = run.metadata;

    return {
      avgHumanPlayers: mergeAverage(
        { existing: existing?.avgHumanPlayers, value: metadata?.humanPlayers },
      ),
      maxHumanPlayers: mergeMinMax(
        { existing: existing?.maxHumanPlayers, value: metadata?.humanPlayers },
      ),
    };
  }
}

/**
 * The server name of a trimmed `hostname: "Server Name"` status line (quotes
 * optional), trimmed; `undefined` when the line is not a hostname line. The
 * same result as `/^hostname\s*:\s*"?([^"]+)"?$/i` + `.trim()`, without that
 * regex's overlapping quantifiers (polynomial backtracking on a long line).
 */
export function parseHostnameValue({ line }: { line: string }): string | undefined {
  const prefix = /^hostname\s*:/i.exec(line);
  if (!prefix) return undefined;
  const rest = line.slice(prefix[0].length);
  let value = rest.trimStart();
  // A lone `"` after whitespace: the regex captures the whitespace instead.
  if (value === '"') return value.length < rest.length ? "" : undefined;
  if (value.startsWith('"')) value = value.slice(1);
  if (value.endsWith('"')) value = value.slice(0, -1);
  if (value === "" || value.includes('"')) return undefined;
  return value.trim();
}
