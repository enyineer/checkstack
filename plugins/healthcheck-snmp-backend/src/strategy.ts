import {
  HealthCheckStrategyBase,
  type ConnectedClient,
  type HealthCheckRunForAggregation,
  type StrategyTemplate,
} from "@checkstack/healthcheck-backend-api";
import { StrategyCategory } from "@checkstack/healthcheck-common";
import { extractErrorMessage, Versioned } from "@checkstack/common";
import {
  snmpConfigSchema,
  snmpResultSchema,
  snmpAggregatedFields,
  renderedHostSchema,
  createSnmpAggregatedResult,
  mergeSnmpAggregated,
  type SnmpConfig,
  type SnmpResult,
  type SnmpAggregatedResult,
} from "./schemas";
import {
  defaultSnmpSessionFactory,
  type RawSnmpVarbindWithOid,
  type SnmpSessionFactory,
} from "./snmp-session";
import { normalizeVarbind } from "./snmp-varbind";
import {
  snmpTransportPlugin,
  type SnmpTransportClient,
  type SnmpRequest,
  type SnmpVarbindResult,
  type SnmpResult as SnmpTransportResult,
} from "./transport-client";

// ============================================================================
// STRATEGY
// ============================================================================

/** Normalize a raw varbind into the assertable per-OID shape. */
function toVarbindResult(raw: RawSnmpVarbindWithOid): SnmpVarbindResult {
  const normalized = normalizeVarbind(raw);
  return {
    oid: raw.oid,
    valueType: normalized.typeName,
    ...(normalized.numericValue === undefined
      ? {}
      : { value: normalized.numericValue }),
    valueString: normalized.stringValue,
  };
}

export class SnmpHealthCheckStrategy extends HealthCheckStrategyBase<
  SnmpConfig,
  SnmpTransportClient,
  SnmpResult,
  typeof snmpAggregatedFields
> {
  id = "snmp";
  transport = snmpTransportPlugin;
  label = "SNMP";
  description = "Read a value from an SNMP agent and check it";
  category = StrategyCategory.NETWORKING;
  connectionIsTheCheck = false;
  example = "a value to read";
  /** Starting points shown as type chips in the health-check editor. */
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "snmp",
      label: "SNMP value",
      description: "Read an SNMP OID and check the value.",
      icon: "Router",
      collectors: [{ collectorId: "healthcheck-snmp.snmp" }],
    },
    {
      id: "snmp-interfaces",
      label: "Interface traffic and errors",
      description: "Status, traffic and errors of a device's network interfaces.",
      icon: "Network",
      collectors: [{ collectorId: "healthcheck-snmp.snmp-interfaces" }],
    },
  ];

  private sessionFactory: SnmpSessionFactory;

  constructor(sessionFactory: SnmpSessionFactory = defaultSnmpSessionFactory) {
    super();
    this.sessionFactory = sessionFactory;
  }

  config: Versioned<SnmpConfig> = new Versioned({
    version: 1,
    schema: snmpConfigSchema,
  });

  result: Versioned<SnmpResult> = new Versioned({
    version: 1,
    schema: snmpResultSchema,
  });

  aggregatedResult = createSnmpAggregatedResult();

  mergeResult({
    existing,
    run,
  }: {
    existing: SnmpAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<SnmpResult>;
  }): SnmpAggregatedResult {
    return mergeSnmpAggregated(existing, run);
  }

  protected async connect({
    config: validatedConfig,
  }: {
    config: SnmpConfig;
  }): Promise<ConnectedClient<SnmpTransportClient>> {
    // Post-render guard: `host` is a templatable string, so `.min(1)` cannot run
    // at store time. The executor has already rendered `{{ environment.* }}`
    // into `config.host`; reject a render that collapsed to empty here so the
    // run fails clearly instead of building a session for an empty target.
    const host = renderedHostSchema.safeParse(validatedConfig.host);
    if (!host.success) {
      throw new Error(
        `Rendered host is empty: ${JSON.stringify(validatedConfig.host)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      );
    }

    const session = await this.sessionFactory({
      ...validatedConfig,
      host: host.data,
    });

    const client: SnmpTransportClient = {
      exec: async (request: SnmpRequest): Promise<SnmpTransportResult> => {
        const start = performance.now();
        const elapsed = (): number =>
          Math.max(0, Math.round(performance.now() - start));

        try {
          if (request.operation === "getMany") {
            const raws = await session.getMany(request.oids);
            return {
              valueType: "Multiple",
              responseTimeMs: elapsed(),
              varbinds: raws.map((raw) => toVarbindResult(raw)),
            };
          }
          if (request.operation === "walk") {
            const { varbinds, truncated } = await session.walk({
              oid: request.oid,
              maxEntries: request.maxEntries,
            });
            return {
              valueType: "Walk",
              responseTimeMs: elapsed(),
              varbinds: varbinds.map((varbind) => toVarbindResult(varbind)),
              truncated,
            };
          }
          const raw = await session.get(request.oid);
          // An exception varbind (noSuchObject / noSuchInstance / endOfMibView)
          // and any returned value are COMPLETED responses: expose them as
          // assertable metrics, never as a transport `error`.
          const normalized = normalizeVarbind(raw);
          return {
            value: normalized.numericValue,
            valueString: normalized.stringValue,
            valueType: normalized.typeName,
            responseTimeMs: elapsed(),
          };
        } catch (error_) {
          // Only a genuine transport failure lands here (socket unreachable,
          // timeout / abort, v3 auth handshake failure).
          return {
            valueType: "error",
            responseTimeMs: elapsed(),
            error: extractErrorMessage(error_),
          };
        }
      },
    };

    return {
      client,
      close: async () => session.close(),
    };
  }
}
