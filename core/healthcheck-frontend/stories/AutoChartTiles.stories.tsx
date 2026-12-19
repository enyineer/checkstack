import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import { computeAssertionKey } from "@checkstack/healthcheck-common";
import { extractChartFields } from "../src/auto-charts/schema-parser";
import { TileGrid } from "../src/auto-charts/AutoChartGrid";
import {
  buildAssertionTileModels,
  buildTileModels,
  type TileBucket,
} from "../src/auto-charts/tile-model.logic";
import { labelForAssertionKey } from "../src/components/assertion-display.logic";

/**
 * The AUTOMATIC health-check charts: every tile below is built by the real
 * pipeline (`extractChartFields` over a result schema carrying `x-chart-*`
 * annotations -> `buildTileModels` over aggregated buckets -> `TileGrid`), the
 * same path the health-check drawer takes. Click a tile to expand it into its
 * full chart.
 *
 *   x-chart-type  tile kind        expanded chart
 *   line/counter  number           TimeSeriesChart (+ Expected band)
 *   gauge         gauge            KpiValue + GraduatedScale
 *   bar/pie       distribution     DistributionBar
 *   boolean       boolean          HeartbeatStrip
 *   text          category         CategoryRibbon
 *   status        status           (summary only)
 */
const meta: Meta = {
  title: "Health checks/Auto chart tiles",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

const INSTANCE = "inst-1";
const COLLECTOR = "collector-demo.metrics";
const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 5, 15, 0, 0);

/** Deterministic jitter so the stories are stable across reloads. */
function wave({ i, base, amp }: { i: number; base: number; amp: number }): number {
  return Math.round(base + Math.sin(i / 3) * amp + ((i * 7919) % 13) - 6);
}

function buckets({
  count,
  fields,
}: {
  count: number;
  fields: (i: number) => Record<string, unknown>;
}): TileBucket[] {
  return Array.from({ length: count }, (_, i) => ({
    bucketStart: new Date(T0 + i * HOUR),
    bucketEnd: new Date(T0 + (i + 1) * HOUR),
    runCount: 60,
    aggregatedResult: { collectors: { [INSTANCE]: fields(i) } },
  }));
}

/** A result schema whose annotations drive the charts, as collectors emit them. */
function fieldsFor({
  properties,
}: {
  properties: Record<string, Record<string, unknown>>;
}) {
  return extractChartFields({
    type: "object",
    properties: {
      collectors: {
        type: "object",
        properties: {
          [COLLECTOR]: { type: "object", properties },
        },
      },
    },
  });
}

const Demo: React.FC<{
  properties: Record<string, Record<string, unknown>>;
  data: TileBucket[];
  expandFirst?: boolean;
}> = ({ properties, data }) => {
  const tiles = buildTileModels({
    fields: fieldsFor({ properties }),
    buckets: data,
    baselines: [],
    instanceKey: INSTANCE,
  });
  if (tiles.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No tiles: with no data in the window the grid renders nothing (the drawer shows its own
        empty state).
      </p>
    );
  }
  return (
    <div className="max-w-3xl">
      <TileGrid tiles={tiles} />
    </div>
  );
};

const number = (extra: Record<string, unknown>) => ({
  type: "number",
  "x-chart-type": "line",
  ...extra,
});

/** One tile per chart type with realistic data: the full tour. */
export const AllChartTypes: Story = {
  render: () => (
    <Demo
      properties={{
        responseTime: number({ "x-chart-label": "Response time", "x-chart-unit": "ms", "x-chart-priority": 10, "x-chart-good-direction": "down" }),
        activeConnections: number({ "x-chart-type": "counter", "x-chart-label": "Active connections" }),
        successRate: { type: "number", "x-chart-type": "gauge", "x-chart-label": "Success rate", "x-chart-unit": "%", "x-chart-good-direction": "up" },
        statusCodeCounts: { type: "object", "x-chart-type": "bar", "x-chart-label": "Status codes" },
        connected: { type: "boolean", "x-chart-type": "boolean", "x-chart-label": "Connected" },
        role: { type: "string", "x-chart-type": "text", "x-chart-label": "Replica role" },
        lastError: { type: "string", "x-chart-type": "status", "x-chart-label": "Last error" },
      }}
      data={buckets({
        count: 48,
        fields: (i) => ({
          responseTime: wave({ i, base: 140, amp: 40 }),
          activeConnections: wave({ i, base: 220, amp: 30 }),
          successRate: i === 30 ? 91.4 : 99.6,
          statusCodeCounts: { "200": 5400 - i * 3, "301": 120, "404": 31, "500": i === 30 ? 38 : 2 },
          connected: i !== 30,
          role: i > 20 && i < 24 ? "replica" : "primary",
          lastError: "",
        }),
      })}
    />
  ),
};

/** Latency across magnitudes: the unit formatter switches ms -> s -> min instead of "125000ms". */
export const NumberUnitsAndMagnitudes: Story = {
  render: () => (
    <Demo
      properties={{
        fast: number({ "x-chart-label": "DNS lookup", "x-chart-unit": "ms" }),
        slow: number({ "x-chart-label": "Backup duration", "x-chart-unit": "ms" }),
        seconds: number({ "x-chart-label": "Job runtime", "x-chart-unit": "s" }),
        bytes: number({ "x-chart-label": "Disk used", "x-chart-unit": "bytes" }),
        megabytes: number({ "x-chart-label": "Heap", "x-chart-unit": "MB" }),
        perMinute: number({ "x-chart-label": "Throughput", "x-chart-unit": "/min" }),
        days: number({ "x-chart-label": "Certificate validity", "x-chart-unit": "days" }),
        tiny: number({ "x-chart-label": "Error ratio" }),
      }}
      data={buckets({
        count: 24,
        fields: (i) => ({
          fast: 0.4 + (i % 5) * 0.1,
          slow: 125_000 + i * 4000,
          seconds: 95 + i,
          bytes: 3_221_225_472 + i * 90_000_000,
          megabytes: 512 + i * 3,
          perMinute: 18_500 + i * 120,
          days: 90 - i,
          tiny: 0.0004 + i * 0.000_01,
        }),
      })}
    />
  ),
};

/** A single bucket: tiles render a value, expansion draws a dot (no line to connect). */
export const SingleBucket: Story = {
  render: () => (
    <Demo
      properties={{
        responseTime: number({ "x-chart-label": "Response time", "x-chart-unit": "ms" }),
        connected: { type: "boolean", "x-chart-type": "boolean", "x-chart-label": "Connected" },
      }}
      data={buckets({ count: 1, fields: () => ({ responseTime: 142, connected: true }) })}
    />
  ),
};

/** No buckets at all: the grid renders nothing. */
export const NoData: Story = {
  render: () => (
    <Demo
      properties={{ responseTime: number({ "x-chart-label": "Response time", "x-chart-unit": "ms" }) }}
      data={[]}
    />
  ),
};

/** Every value zero: ticks still read 0.. (not NaN), sparkline is a flat line. */
export const AllZero: Story = {
  render: () => (
    <Demo
      properties={{
        errors: number({ "x-chart-label": "Errors", "x-chart-good-direction": "down" }),
        queueDepth: number({ "x-chart-label": "Queue depth", "x-chart-unit": "ms" }),
        failureRate: { type: "number", "x-chart-type": "gauge", "x-chart-label": "Failure rate", "x-chart-unit": "%", "x-chart-good-direction": "down" },
      }}
      data={buckets({ count: 24, fields: () => ({ errors: 0, queueDepth: 0, failureRate: 0 }) })}
    />
  ),
};

/** Buckets that miss the field (collector skipped / partial data): gaps are skipped, not drawn as zero. */
export const GapsInTheData: Story = {
  render: () => (
    <Demo
      properties={{
        responseTime: number({ "x-chart-label": "Response time", "x-chart-unit": "ms" }),
        connected: { type: "boolean", "x-chart-type": "boolean", "x-chart-label": "Connected" },
      }}
      data={buckets({
        count: 36,
        fields: (i) =>
          i > 10 && i < 22
            ? {}
            : { responseTime: wave({ i, base: 180, amp: 50 }), connected: i % 9 !== 0 },
      })}
    />
  ),
};

/** Gauges at the edges: 0%, 100%, and 99.95% (two decimals so it is not shown as 100%). */
export const GaugeEdges: Story = {
  render: () => (
    <Demo
      properties={{
        zero: { type: "number", "x-chart-type": "gauge", "x-chart-label": "Cache hit rate", "x-chart-unit": "%", "x-chart-good-direction": "up" },
        full: { type: "number", "x-chart-type": "gauge", "x-chart-label": "Disk free", "x-chart-unit": "%", "x-chart-good-direction": "up" },
        nearFull: { type: "number", "x-chart-type": "gauge", "x-chart-label": "Availability", "x-chart-unit": "%", "x-chart-good-direction": "up" },
        overshoot: { type: "number", "x-chart-type": "gauge", "x-chart-label": "CPU (reported 112%)", "x-chart-unit": "%", "x-chart-good-direction": "down" },
      }}
      data={buckets({
        count: 12,
        fields: () => ({ zero: 0, full: 100, nearFull: 99.95, overshoot: 112 }),
      })}
    />
  ),
};

/** Distribution kinds: a long tail rolls up to "Other"; long labels and huge counts stay readable. */
export const DistributionEdges: Story = {
  render: () => (
    <Demo
      properties={{
        regions: { type: "object", "x-chart-type": "bar", "x-chart-label": "Requests per region" },
        endpoints: { type: "object", "x-chart-type": "pie", "x-chart-label": "Slowest endpoints (pie annotation renders as a bar)" },
        single: { type: "object", "x-chart-type": "bar", "x-chart-label": "Protocol" },
      }}
      data={buckets({
        count: 6,
        fields: () => ({
          regions: Object.fromEntries(
            Array.from({ length: 14 }, (_, i) => [`eu-central-${i + 1}`, 4_000_000 - i * 250_000]),
          ),
          endpoints: {
            "/api/v2/orders/{orderId}/line-items/{lineItemId}/adjustments": 900,
            "/api/v2/customers/{customerId}/payment-methods": 400,
            "/healthz": 12,
          },
          single: { "HTTP/2": 5200 },
        }),
      })}
    />
  ),
};

/** Boolean + text kinds with flips: a failing run and a role change stand out. */
export const BooleanAndCategoryHistory: Story = {
  render: () => (
    <Demo
      properties={{
        tlsValid: { type: "boolean", "x-chart-type": "boolean", "x-chart-label": "TLS valid", "x-chart-true-label": "valid", "x-chart-false-label": "invalid" },
        allUp: { type: "boolean", "x-chart-type": "boolean", "x-chart-label": "Reachable" },
        build: { type: "string", "x-chart-type": "text", "x-chart-label": "Deployed build" },
        stable: { type: "string", "x-chart-type": "text", "x-chart-label": "Cluster state" },
      }}
      data={buckets({
        count: 48,
        fields: (i) => ({
          tlsValid: i < 40 || i > 43,
          allUp: true,
          build: i < 30 ? "build-2026.06.14-a1b2c3d" : "build-2026.06.15-e4f5a6b",
          stable: "green",
        }),
      })}
    />
  ),
};

/** Many tiles in one group: priority ordering puts the headline metric first. */
export const ManyTilesPriorityOrder: Story = {
  render: () => (
    <Demo
      properties={Object.fromEntries(
        Array.from({ length: 11 }, (_, i) => [
          `metric${i}`,
          number({
            "x-chart-label": i === 10 ? "Headline latency (priority 1)" : `Metric number ${i + 1} with a rather long descriptive label`,
            "x-chart-unit": "ms",
            ...(i === 10 ? { "x-chart-priority": 1 } : {}),
          }),
        ]),
      )}
      data={buckets({
        count: 24,
        fields: (i) => Object.fromEntries(Array.from({ length: 11 }, (_, m) => [`metric${m}`, wave({ i, base: 80 + m * 15, amp: 10 + m })])),
      })}
    />
  ),
};

const ASSERTION_KEY = computeAssertionKey({
  assertion: { field: "statusCode", operator: "equals", value: 200 },
});
const OLD_ASSERTION_KEY = computeAssertionKey({
  assertion: { field: "statusCode", operator: "equals", value: 201 },
});

/** Assertion pass-rate tiles: a failing window, and an assertion that is no longer configured. */
export const AssertionTiles: Story = {
  render: () => {
    const data: TileBucket[] = Array.from({ length: 36 }, (_, i) => ({
      bucketStart: new Date(T0 + i * HOUR),
      bucketEnd: new Date(T0 + (i + 1) * HOUR),
      runCount: 60,
      aggregatedResult: {
        collectors: {},
        assertions: {
          [INSTANCE]: {
            [ASSERTION_KEY]: { passCount: i === 20 ? 31 : 60, failCount: i === 20 ? 29 : 0 },
            [OLD_ASSERTION_KEY]: { passCount: i < 12 ? 60 : 0, failCount: 0 },
          },
        },
      },
    }));
    const assertionTiles = buildAssertionTileModels({
      buckets: data,
      instanceKey: INSTANCE,
      configuredKeys: [ASSERTION_KEY],
      labelForKey: labelForAssertionKey,
    });
    return (
      <div className="max-w-3xl">
        <TileGrid tiles={[]} assertionTiles={assertionTiles} />
      </div>
    );
  },
};

/** The same grid in the dark theme (toolbar theme switcher also works). */
export const DarkTheme: Story = {
  render: () => (
    <div className="dark rounded-xl border bg-background p-4 text-foreground">
      <Demo
        properties={{
          responseTime: number({ "x-chart-label": "Response time", "x-chart-unit": "ms" }),
          successRate: { type: "number", "x-chart-type": "gauge", "x-chart-label": "Success rate", "x-chart-unit": "%", "x-chart-good-direction": "up" },
          connected: { type: "boolean", "x-chart-type": "boolean", "x-chart-label": "Connected" },
        }}
        data={buckets({
          count: 36,
          fields: (i) => ({
            responseTime: wave({ i, base: 140, amp: 40 }),
            successRate: 98.4,
            connected: i !== 12,
          }),
        })}
      />
    </div>
  ),
};
