import { describe, expect, test } from "bun:test";
import { accessPair, defineCapabilities } from "@checkstack/common";
import {
  describePublicAccessGap,
  findPublicAccessGaps,
  resolveDataSourceRequirement,
} from "./public-access";

const metrics = accessPair(
  "stream",
  { read: { description: "read" }, manage: { description: "manage" } },
  { pluginId: "metricstream" },
);
const health = accessPair(
  "status",
  { read: { description: "read" }, manage: { description: "manage" } },
  { pluginId: "healthcheck" },
);
const dash = accessPair(
  "dashboard",
  { read: { description: "read" }, manage: { description: "manage" } },
  { pluginId: "dashboards" },
);

const registry = [
  ...Object.values(
    defineCapabilities(
      { pluginId: "dashboards" },
      {
        viewPublished: {
          title: "View public dashboards",
          description: "Open public dashboards.",
          level: "view",
          rules: [dash.read],
          publicSafe: true,
        },
      },
    ),
  ),
  ...Object.values(
    defineCapabilities(
      { pluginId: "metricstream" },
      {
        view: {
          title: "View metric streams",
          description: "See metrics.",
          level: "view",
          rules: [metrics.read],
        },
      },
    ),
  ),
  ...Object.values(
    defineCapabilities(
      { pluginId: "healthcheck" },
      {
        viewStatus: {
          title: "View health status",
          description: "See health.",
          level: "view",
          rules: [health.read],
          publicSafe: true,
        },
      },
    ),
  ),
];

describe("resolveDataSourceRequirement", () => {
  test("returns exactly the declared requirement, an empty list means nothing needed", () => {
    expect(
      resolveDataSourceRequirement({
        spec: {
          dataSourceId: "metricstream.metric",
          label: "Metrics",
          requiredCapabilities: ["metricstream.view"],
        },
      }),
    ).toEqual({
      dataSourceId: "metricstream.metric",
      label: "Metrics",
      capabilityIds: ["metricstream.view"],
    });
    expect(
      resolveDataSourceRequirement({
        spec: { dataSourceId: "x.y", label: "X", requiredCapabilities: [] },
      }).capabilityIds,
    ).toEqual([]);
  });
});

describe("findPublicAccessGaps", () => {
  const requirements = [
    resolveDataSourceRequirement({
      spec: {
        dataSourceId: "metricstream.metric",
        label: "Metrics",
        requiredCapabilities: ["metricstream.view"],
      },
    }),
    resolveDataSourceRequirement({
      spec: {
        dataSourceId: "healthcheck.metrics",
        label: "Health checks",
        requiredCapabilities: ["healthcheck.viewStatus"],
      },
    }),
  ];

  test("a guest with nothing misses opening public dashboards and every data source", () => {
    const gaps = findPublicAccessGaps({
      requirements,
      registry,
      anonymousRules: [],
    });
    expect(gaps.map((g) => g.source)).toEqual([
      "dashboards",
      "metricstream.metric",
      "healthcheck.metrics",
    ]);
    const metric = gaps.find((g) => g.source === "metricstream.metric");
    expect(metric?.missing).toEqual([
      {
        capabilityId: "metricstream.view",
        title: "View metric streams",
        publicSafe: false,
      },
    ]);
  });

  test("granted rules (including a higher level) clear the gap", () => {
    const gaps = findPublicAccessGaps({
      requirements,
      registry,
      anonymousRules: [
        "dashboards.dashboard.read",
        "healthcheck.status.manage", // implies read
      ],
    });
    expect(gaps.map((g) => g.source)).toEqual(["metricstream.metric"]);
  });

  test("the wildcard leaves no gap", () => {
    expect(
      findPublicAccessGaps({ requirements, registry, anonymousRules: ["*"] }),
    ).toEqual([]);
  });

  test("describes a gap and flags capabilities that cannot be granted to guests", () => {
    const [, metric] = findPublicAccessGaps({
      requirements,
      registry,
      anonymousRules: [],
    });
    expect(describePublicAccessGap({ gap: metric })).toBe(
      "Metrics: guests need View metric streams (cannot be granted to guests).",
    );
  });
});
