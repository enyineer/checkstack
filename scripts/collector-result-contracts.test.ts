/**
 * Guard: every built-in collector declares a sound result contract.
 *
 * The contract is what the rule editor, the AI tools and the run viewer read
 * about a collector's result (labels, kinds, units, default rules, viewer).
 * A field declared assertable but missing from the schema, a default rule the
 * validator rejects, or an unknown viewer kind would show up as a broken
 * editor or a check that fails on its first run. This test catches all three,
 * and the file sweep makes sure a new collector cannot skip the list.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import {
  validateAssertionSet,
  type CollectorResultContract,
} from "../core/common/src/index.ts";
import {
  auditCollectorResultContract,
} from "../core/common/src/assertions/collector-result.ts";
import { BUILT_IN_RESULT_VIEWER_IDS } from "../core/healthcheck-common/src/result-viewers.ts";
import { operationLatencyResultContract } from "../core/tracestream-backend/src/health/operation-latency-collector.ts";
import { traceWindowResultContract } from "../core/tracestream-backend/src/health/window-collector.ts";
import { patternMetricResultContract } from "../core/logstream-backend/src/health/pattern-metric-collector.ts";
import { patternOccurrenceResultContract } from "../core/logstream-backend/src/health/pattern-occurrence-collector.ts";
import { windowMetricsResultContract } from "../core/logstream-backend/src/health/window-metrics-collector.ts";
import { metricWindowResultContract } from "../core/metricstream-backend/src/health/metric-window-collector.ts";
import { lookupResultContract } from "../plugins/healthcheck-dns-backend/src/lookup-collector.ts";
import { consistencyResultContract } from "../plugins/healthcheck-dns-backend/src/consistency-collector.ts";
import { snmpInterfacesResultContract } from "../plugins/healthcheck-snmp-backend/src/snmp-interfaces-collector.ts";
import { snmpTableResultContract } from "../plugins/healthcheck-snmp-backend/src/snmp-table-collectors.ts";
import { expiryResultContract } from "../plugins/healthcheck-domain-backend/src/expiry-collector.ts";
import { cronJobResultContract } from "../plugins/healthcheck-kubernetes-backend/src/cronjob-collector.ts";
import { nodesResultContract } from "../plugins/healthcheck-kubernetes-backend/src/nodes-collector.ts";
import { podsResultContract } from "../plugins/healthcheck-kubernetes-backend/src/pods-collector.ts";
import { workloadResultContract } from "../plugins/healthcheck-kubernetes-backend/src/workload-collector.ts";
import { grpcHealthResultContract } from "../plugins/healthcheck-grpc-backend/src/health-collector.ts";
import { requestResultContract } from "../plugins/healthcheck-http-backend/src/request-collector.ts";
import { flowResultContract as httpFlowResultContract } from "../plugins/healthcheck-http-backend/src/flow-collector.ts";
import { browserFlowResultContract } from "../plugins/healthcheck-browser-backend/src/flow-collector.ts";
import { queryResultContract as mysqlQueryResultContract } from "../plugins/healthcheck-mysql-backend/src/query-collector.ts";
import { queryResultContract as postgresQueryResultContract } from "../plugins/healthcheck-postgres-backend/src/query-collector.ts";
import { pingResultContract } from "../plugins/healthcheck-ping-backend/src/ping-collector.ts";
import { pingResultContract as pushPingResultContract } from "../plugins/healthcheck-push-backend/src/ping-collector.ts";
import { commandResultContract as rconCommandResultContract } from "../plugins/healthcheck-rcon-backend/src/command-collector.ts";
import { minecraftPlayersResultContract } from "../plugins/healthcheck-rcon-backend/src/collectors/minecraft-players.ts";
import { minecraftServerResultContract } from "../plugins/healthcheck-rcon-backend/src/collectors/minecraft-server.ts";
import { sourcePlayersResultContract } from "../plugins/healthcheck-rcon-backend/src/collectors/source-players.ts";
import { sourceStatusResultContract } from "../plugins/healthcheck-rcon-backend/src/collectors/source-status.ts";
import { commandResultContract as redisCommandResultContract } from "../plugins/healthcheck-redis-backend/src/command-collector.ts";
import { snmpResultContract } from "../plugins/healthcheck-snmp-backend/src/snmp-collector.ts";
import { executeResultContract } from "../plugins/healthcheck-script-backend/src/execute-collector.ts";
import { inlineScriptResultContract } from "../plugins/healthcheck-script-backend/src/inline-script-collector.ts";
import { commandResultContract as sshCommandResultContract } from "../plugins/healthcheck-ssh-backend/src/command-collector.ts";
import { bannerResultContract } from "../plugins/healthcheck-tcp-backend/src/banner-collector.ts";
import { certificateResultContract } from "../plugins/healthcheck-tls-backend/src/certificate-collector.ts";
import { cpuResultContract } from "../plugins/collector-hardware-backend/src/collectors/cpu.ts";
import { diskResultContract } from "../plugins/collector-hardware-backend/src/collectors/disk.ts";
import { memoryResultContract } from "../plugins/collector-hardware-backend/src/collectors/memory.ts";
import { buildHistoryResultContract } from "../plugins/healthcheck-jenkins-backend/src/collectors/build-history.ts";
import { jobStatusResultContract } from "../plugins/healthcheck-jenkins-backend/src/collectors/job-status.ts";
import { nodeHealthResultContract } from "../plugins/healthcheck-jenkins-backend/src/collectors/node-health.ts";
import { queueInfoResultContract } from "../plugins/healthcheck-jenkins-backend/src/collectors/queue-info.ts";
import { serverInfoResultContract } from "../plugins/healthcheck-jenkins-backend/src/collectors/server-info.ts";
import { statsResultContract } from "../plugins/healthcheck-container-backend/src/collectors/stats-collector.ts";
import { statusResultContract } from "../plugins/healthcheck-container-backend/src/collectors/status-collector.ts";
import { sessionResultContract as smtpSessionResultContract } from "../plugins/healthcheck-smtp-backend/src/session-collector.ts";
import { authResultContract as smtpAuthResultContract } from "../plugins/healthcheck-smtp-backend/src/auth-collector.ts";
import { recipientResultContract as smtpRecipientResultContract } from "../plugins/healthcheck-smtp-backend/src/recipient-collector.ts";
import { sessionResultContract as imapSessionResultContract } from "../plugins/healthcheck-imap-backend/src/session-collector.ts";
import { mailboxResultContract as imapMailboxResultContract } from "../plugins/healthcheck-imap-backend/src/mailbox-collector.ts";
import { sessionResultContract as pop3SessionResultContract } from "../plugins/healthcheck-pop3-backend/src/session-collector.ts";
import { mailboxResultContract as pop3MailboxResultContract } from "../plugins/healthcheck-pop3-backend/src/mailbox-collector.ts";
import { bindResultContract as ldapBindResultContract } from "../plugins/healthcheck-ldap-backend/src/bind-collector.ts";
import { searchResultContract as ldapSearchResultContract } from "../plugins/healthcheck-ldap-backend/src/search-collector.ts";
import { sessionResultContract as mqttSessionResultContract } from "../plugins/healthcheck-mqtt-backend/src/session-collector.ts";
import { roundTripResultContract as mqttRoundTripResultContract } from "../plugins/healthcheck-mqtt-backend/src/roundtrip-collector.ts";
import { retainedResultContract as mqttRetainedResultContract } from "../plugins/healthcheck-mqtt-backend/src/retained-collector.ts";
import { connectionResultContract as wsConnectionResultContract } from "../plugins/healthcheck-websocket-backend/src/connection-collector.ts";
import { messageResultContract as wsMessageResultContract } from "../plugins/healthcheck-websocket-backend/src/message-collector.ts";
import { closeResultContract as wsCloseResultContract } from "../plugins/healthcheck-websocket-backend/src/close-collector.ts";
import { deliveryResultContract as mailDeliveryResultContract } from "../plugins/healthcheck-mail-roundtrip-backend/src/delivery-collector.ts";

const ROOT = join(import.meta.dir, "..");

/** Every built-in collector's contract, keyed by its source file. */
const CONTRACTS: Record<string, CollectorResultContract<unknown, string>> = {
  "core/tracestream-backend/src/health/operation-latency-collector.ts": operationLatencyResultContract,
  "core/tracestream-backend/src/health/window-collector.ts": traceWindowResultContract,
  "core/logstream-backend/src/health/pattern-metric-collector.ts": patternMetricResultContract,
  "core/logstream-backend/src/health/pattern-occurrence-collector.ts": patternOccurrenceResultContract,
  "core/logstream-backend/src/health/window-metrics-collector.ts": windowMetricsResultContract,
  "core/metricstream-backend/src/health/metric-window-collector.ts": metricWindowResultContract,
  "plugins/healthcheck-dns-backend/src/lookup-collector.ts": lookupResultContract,
  "plugins/healthcheck-dns-backend/src/consistency-collector.ts": consistencyResultContract,
  "plugins/healthcheck-snmp-backend/src/snmp-interfaces-collector.ts": snmpInterfacesResultContract,
  "plugins/healthcheck-snmp-backend/src/snmp-table-collectors.ts": snmpTableResultContract,
  "plugins/healthcheck-domain-backend/src/expiry-collector.ts": expiryResultContract,
  "plugins/healthcheck-kubernetes-backend/src/cronjob-collector.ts": cronJobResultContract,
  "plugins/healthcheck-kubernetes-backend/src/nodes-collector.ts": nodesResultContract,
  "plugins/healthcheck-kubernetes-backend/src/pods-collector.ts": podsResultContract,
  "plugins/healthcheck-kubernetes-backend/src/workload-collector.ts": workloadResultContract,
  "plugins/healthcheck-grpc-backend/src/health-collector.ts": grpcHealthResultContract,
  "plugins/healthcheck-http-backend/src/request-collector.ts": requestResultContract,
  "plugins/healthcheck-http-backend/src/flow-collector.ts": httpFlowResultContract,
  "plugins/healthcheck-browser-backend/src/flow-collector.ts": browserFlowResultContract,
  "plugins/healthcheck-mysql-backend/src/query-collector.ts": mysqlQueryResultContract,
  "plugins/healthcheck-postgres-backend/src/query-collector.ts": postgresQueryResultContract,
  "plugins/healthcheck-ping-backend/src/ping-collector.ts": pingResultContract,
  "plugins/healthcheck-push-backend/src/ping-collector.ts": pushPingResultContract,
  "plugins/healthcheck-rcon-backend/src/command-collector.ts": rconCommandResultContract,
  "plugins/healthcheck-rcon-backend/src/collectors/minecraft-players.ts": minecraftPlayersResultContract,
  "plugins/healthcheck-rcon-backend/src/collectors/minecraft-server.ts": minecraftServerResultContract,
  "plugins/healthcheck-rcon-backend/src/collectors/source-players.ts": sourcePlayersResultContract,
  "plugins/healthcheck-rcon-backend/src/collectors/source-status.ts": sourceStatusResultContract,
  "plugins/healthcheck-redis-backend/src/command-collector.ts": redisCommandResultContract,
  "plugins/healthcheck-snmp-backend/src/snmp-collector.ts": snmpResultContract,
  "plugins/healthcheck-script-backend/src/execute-collector.ts": executeResultContract,
  "plugins/healthcheck-script-backend/src/inline-script-collector.ts": inlineScriptResultContract,
  "plugins/healthcheck-ssh-backend/src/command-collector.ts": sshCommandResultContract,
  "plugins/healthcheck-tcp-backend/src/banner-collector.ts": bannerResultContract,
  "plugins/healthcheck-tls-backend/src/certificate-collector.ts": certificateResultContract,
  "plugins/collector-hardware-backend/src/collectors/cpu.ts": cpuResultContract,
  "plugins/collector-hardware-backend/src/collectors/disk.ts": diskResultContract,
  "plugins/collector-hardware-backend/src/collectors/memory.ts": memoryResultContract,
  "plugins/healthcheck-jenkins-backend/src/collectors/build-history.ts": buildHistoryResultContract,
  "plugins/healthcheck-jenkins-backend/src/collectors/job-status.ts": jobStatusResultContract,
  "plugins/healthcheck-jenkins-backend/src/collectors/node-health.ts": nodeHealthResultContract,
  "plugins/healthcheck-jenkins-backend/src/collectors/queue-info.ts": queueInfoResultContract,
  "plugins/healthcheck-jenkins-backend/src/collectors/server-info.ts": serverInfoResultContract,
  "plugins/healthcheck-container-backend/src/collectors/stats-collector.ts": statsResultContract,
  "plugins/healthcheck-container-backend/src/collectors/status-collector.ts": statusResultContract,
  "plugins/healthcheck-smtp-backend/src/session-collector.ts": smtpSessionResultContract,
  "plugins/healthcheck-smtp-backend/src/auth-collector.ts": smtpAuthResultContract,
  "plugins/healthcheck-smtp-backend/src/recipient-collector.ts": smtpRecipientResultContract,
  "plugins/healthcheck-imap-backend/src/session-collector.ts": imapSessionResultContract,
  "plugins/healthcheck-imap-backend/src/mailbox-collector.ts": imapMailboxResultContract,
  "plugins/healthcheck-pop3-backend/src/session-collector.ts": pop3SessionResultContract,
  "plugins/healthcheck-pop3-backend/src/mailbox-collector.ts": pop3MailboxResultContract,
  "plugins/healthcheck-ldap-backend/src/bind-collector.ts": ldapBindResultContract,
  "plugins/healthcheck-ldap-backend/src/search-collector.ts": ldapSearchResultContract,
  "plugins/healthcheck-mqtt-backend/src/session-collector.ts": mqttSessionResultContract,
  "plugins/healthcheck-mqtt-backend/src/roundtrip-collector.ts": mqttRoundTripResultContract,
  "plugins/healthcheck-mqtt-backend/src/retained-collector.ts": mqttRetainedResultContract,
  "plugins/healthcheck-websocket-backend/src/connection-collector.ts": wsConnectionResultContract,
  "plugins/healthcheck-websocket-backend/src/message-collector.ts": wsMessageResultContract,
  "plugins/healthcheck-websocket-backend/src/close-collector.ts": wsCloseResultContract,
  "plugins/healthcheck-mail-roundtrip-backend/src/delivery-collector.ts": mailDeliveryResultContract,
};

/** Source files (not tests) under the given dirs that implement a collector. */
function collectorSourceFiles(): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === "generated" || name.startsWith(".")) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        walk(path);
        continue;
      }
      if (!name.endsWith(".ts") || name.includes(".test.")) continue;
      const source = readFileSync(path, "utf8");
      if (/(implements|extends)\s+CollectorStrategy</.test(source)) {
        found.push(relative(ROOT, path));
      }
    }
  };
  for (const base of ["plugins", "core"]) {
    for (const pkg of readdirSync(join(ROOT, base))) {
      if (!pkg.endsWith("-backend")) continue;
      // The interface itself and generic infrastructure are not collectors.
      if (pkg === "backend-api") continue;
      const src = join(ROOT, base, pkg, "src");
      try {
        if (statSync(src).isDirectory()) walk(src);
      } catch {
        // package without src/
      }
    }
  }
  return found.sort();
}

describe("collector result contracts", () => {
  it("lists every built-in collector", () => {
    expect(collectorSourceFiles()).toEqual(Object.keys(CONTRACTS).sort());
  });

  for (const [file, contract] of Object.entries(CONTRACTS)) {
    describe(file, () => {
      const dto = contract.toDto();

      it("passes the contract audit", () => {
        expect(auditCollectorResultContract(contract)).toEqual([]);
      });

      it("declares at least one assertable field, each in the result schema", () => {
        expect(dto.assertable.length).toBeGreaterThan(0);
        const shape = (contract.schema as { shape?: Record<string, unknown> })
          .shape;
        expect(shape).toBeDefined();
        for (const field of dto.assertable) {
          expect(Object.keys(shape ?? {})).toContain(field.field);
        }
      });

      it("uses sentence-case labels", () => {
        for (const field of dto.assertable) {
          const first = field.label.charAt(0);
          expect(first).toBe(first.toUpperCase());
          // "Last Success #" style title case is not sentence case.
          const words = field.label.split(" ").slice(1);
          for (const word of words) {
            const isAcronym = word === word.toUpperCase();
            expect(isAcronym || word.charAt(0) === word.charAt(0).toLowerCase()).toBe(
              true,
            );
          }
        }
      });

      it("gives every assertable field a failure phrase that reads after an item's name", () => {
        for (const field of dto.assertable) {
          const phrase = field.symptom;
          // Predicate, lower-case, no trailing period: "<item> stopped receiving samples".
          expect(phrase.trim()).toBe(phrase);
          expect(phrase.length).toBeGreaterThan(5);
          expect(phrase.endsWith(".")).toBe(false);
          const first = phrase.charAt(0);
          expect(first).toBe(first.toLowerCase());
          // Never just the label again, and never a raw field key.
          expect(phrase.toLowerCase()).not.toBe(field.label.toLowerCase());
          expect(phrase).not.toBe(field.field);
        }
      });

      it("has default rules the validator accepts", () => {
        expect(
          validateAssertionSet({ set: dto.defaults, assertable: dto.assertable }),
        ).toEqual([]);
      });

      it("names a declared viewer kind, if any", () => {
        if (dto.viewer === undefined) return;
        expect(BUILT_IN_RESULT_VIEWER_IDS as readonly string[]).toContain(
          dto.viewer,
        );
      });
    });
  }
});

describe("health-check problem story for every built-in collector", () => {
  // Imported late: the story builder pulls the backend package.
  const idLike = /\b[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*\b/;
  for (const [file, contract] of Object.entries(CONTRACTS)) {
    it(`${file}: a failing rule on each assertable field reads as its symptom, never as an id`, async () => {
      const { buildHealthProblemStory } = await import(
        "../core/healthcheck-backend/src/problem-story.ts"
      );
      const { resolveStoredText } = await import("../core/common/src/index.ts");
      const dto = contract.toDto();
      for (const field of dto.assertable) {
        const story = buildHealthProblemStory({
          checkName: "Example check",
          configurationId: "cfg",
          systemId: "sys",
          run: {
            status: "unhealthy",
            metadata: {
              collectors: {
                entry: {
                  _collectorId: "plugin.collector",
                  _assertions: [
                    {
                      key: `${field.field}|equals|1`,
                      field: field.field,
                      operator: "equals",
                      value: "1",
                      valueType: "number",
                      passed: false,
                      state: "fail",
                      actual: "2",
                      ruleId: "r",
                    },
                  ],
                  _verdict: { verdict: "unhealthy", decidedBy: ["r"], groups: [] },
                },
              },
            },
          },
          collectors: [
            { entryId: "entry", label: "Some check item", collectorId: "plugin.collector", contract: dto },
          ],
        });
        expect(resolveStoredText(story.findings[0]!.symptom).toLowerCase()).toBe(
          field.symptom.toLowerCase(),
        );
        const texts = [
          story.headline,
          ...story.findings.flatMap((group) => [
            group.symptom,
            ...group.items.flatMap((item) => [
              item.label,
              ...item.facts.map((fact) => fact.field),
            ]),
          ]),
        ].map((text) => resolveStoredText(text));
        for (const text of texts) {
          expect(text).not.toMatch(idLike);
          // A camelCase result key ("secondsSinceLastSample") is never shown.
          if (/[A-Z]/.test(field.field)) expect(text).not.toContain(field.field);
        }
      }
    });
  }
});
