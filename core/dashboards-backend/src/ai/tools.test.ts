import { describe, expect, it } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import { BUILTIN_VISUALIZATION_SPECS, type Dashboard } from "@checkstack/dashboards-common";
import { ToolValidationError } from "@checkstack/ai-backend-api";
import { MAX_TOOL_RESULT_CHARS } from "@checkstack/ai-backend";
import { createBuildingBlocksRegistry } from "../building-blocks";
import {
  describeBuildingBlockDetails,
  describeBuildingBlocks,
} from "./building-blocks-tool";
import {
  createDashboardsProposeTool,
  publicAccessWarnings,
  type DashboardsProposeInput,
} from "./propose-tool";
import { defineCapabilities, testPluginMetadata } from "@checkstack/common";
import { buildDashboardsGuidance } from "./guidance";
import { createInspectDashboardTool } from "./inspect-tool";
import { appBaseUrl } from "./view-links";
import { metricPanel, testRegistry } from "./test-fixtures";
import { stubRpcClient } from "@checkstack/test-utils-backend";

const principal = { type: "user", id: "u1" } as unknown as AuthUser;

function clientWith({
  dashboard,
  calls = [],
}: {
  dashboard?: Dashboard | null;
  calls?: Array<{ method: string; input: unknown }>;
}): RpcClient {
  const api = {
    getDashboard: async () => dashboard ?? null,
    createDashboard: async (input: unknown) => {
      calls.push({ method: "createDashboard", input });
      return dashboard;
    },
    updateDashboard: async (input: unknown) => {
      calls.push({ method: "updateDashboard", input });
      return dashboard;
    },
  };
  return stubRpcClient({ forPlugin: () => api });
}

const existing: Dashboard = {
  id: "d1",
  systemId: "sys-1",
  title: "API",
  description: null,
  tags: [],
  visibility: "authenticated",
  visibleRoleIds: [],
  createdBy: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  panels: [metricPanel({ id: "a" })],
  settings: { timeRange: { from: "now-6h", to: "now" }, refreshSeconds: 0 },
};

describe("describeBuildingBlocks: what each data source needs", () => {
  it("names the capabilities a viewer needs, as the data source declares them", () => {
    const capabilities = Object.values(
      defineCapabilities({
        plugin: testPluginMetadata({ pluginId: "metricstream" }),
        capabilities: {
          view: {
            title: "View metric streams",
            description: "See metrics.",
            level: "view",
            rules: [],
          },
        },
      }),
    );
    const blocks = describeBuildingBlocks({
      registry: testRegistry(),
      capabilities,
    });
    expect(blocks.dataSources[0].requiredCapabilities).toEqual([
      { id: "metricstream.view", title: "View metric streams", publicSafe: false },
    ]);
  });
});

describe("propose: public dashboards", () => {
  it("warns (never blocks) about data sources a guest cannot use", async () => {
    const api = {
      getPublicAccessGaps: async () => ({
        gaps: [
          {
            source: "metricstream.metric",
            label: "Metrics",
            missing: [
              { capabilityId: "metricstream.view", title: "View metric streams", publicSafe: false },
            ],
          },
        ],
      }),
    };
    const warnings = await publicAccessWarnings({
      rpcClient: stubRpcClient({ forPlugin: () => api }),
      panels: [metricPanel({ id: "p1" })],
    });
    expect(warnings).toEqual([
      {
        path: "visibility",
        message:
          "Metrics: guests need View metric streams (cannot be granted to guests).",
      },
    ]);
  });

  it("skips the advice when the check itself fails", async () => {
    const api = {
      getPublicAccessGaps: async () => {
        throw new Error("boom");
      },
    };
    expect(
      await publicAccessWarnings({
        rpcClient: stubRpcClient({ forPlugin: () => api }),
        panels: [metricPanel({ id: "p1" })],
      }),
    ).toEqual([]);
  });
});

describe("describeBuildingBlocks", () => {
  it("lists visualizations, data sources with JSON schemas and widgets", () => {
    const blocks = describeBuildingBlocks({ registry: testRegistry() });
    expect(blocks.grid?.columns).toBe(24);
    const types = blocks.visualizations?.map((v) => v.type) ?? [];
    expect(types).toContain("dashboards.timeseries");
    expect(types).toContain("dashboards.section");
    const [source] = blocks.dataSources;
    expect(source.dataSourceId).toBe("metricstream.metric");
    // The query schema and how to fill it come from the detail call.
    const [detail] =
      describeBuildingBlockDetails({ registry: testRegistry(), dataSourceId: "metricstream.metric" })
        .dataSources ?? [];
    expect(detail.querySchema).toMatchObject({ type: "object" });
    // Placeholders render to the names chat and MCP clients call.
    expect(detail.howToFill).toContain("metricstream_listStreamsForSystem");
    expect(detail.howToFill).not.toContain("{{tool:");
    expect(blocks.widgets?.available.map((w) => w.widgetId)).toContain(
      "dashboard.system-health",
    );
  });

  it("narrows to one data source", () => {
    const blocks = describeBuildingBlockDetails({ registry: testRegistry(), dataSourceId: "metricstream.metric" });
    expect(Object.keys(blocks)).toEqual(["dataSources"]);
    expect(blocks.dataSources?.[0]?.querySchema).toMatchObject({ type: "object" });
  });
});

describe("building blocks registry", () => {
  it("rejects a data source whose example does not fill its required fields", () => {
    const registry = createBuildingBlocksRegistry();
    const [source] = testRegistry().dataSources();
    expect(() =>
      registry.registerDataSource({ ...source, ai: { ...source.ai, exampleQuery: {} } }),
    ).toThrow(/streamId/);
  });
});

describe("dashboards.propose", () => {
  const tool = createDashboardsProposeTool({ registry: testRegistry() });
  const dryRun = (input: DashboardsProposeInput, dashboard?: Dashboard) => {
    if (!tool.dryRun) throw new Error("dryRun missing");
    return tool.dryRun({ input, principal, rpcClient: clientWith({ dashboard }) });
  };

  it("is a mutate tool gated on the manage rule", () => {
    expect(tool.effect).toBe("mutate");
    expect(tool.requiredAccessRules).toEqual(["dashboards.dashboard.manage"]);
  });

  it("previews a new dashboard with its layout", async () => {
    const preview = await dryRun({ title: "API", systemId: "sys-1", panels: [metricPanel({ id: "a" })] });
    expect(preview.summary).toBe('Create dashboard "API" for its system with 1 panel.');
    expect(preview.payload).toMatchObject({ layoutPreview: expect.stringContaining("A = CPU") });
  });

  it("rejects an invalid draft with every issue", async () => {
    const promise = dryRun({
      title: "API",
      systemId: "sys-1",
      panels: [metricPanel({ id: "a", query: {} }), metricPanel({ id: "b" })],
    });
    await expect(promise).rejects.toThrow(/metricName[\s\S]*overlaps/);
    // A ToolValidationError, so chat and MCP hand the issues back to the model.
    const error = await promise.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ToolValidationError);
    expect((error as ToolValidationError).issues.map((i) => i.path)).toEqual([
      ["panels[0].queries[0].query"],
      ["panels[1].gridPos"],
    ]);
  });

  it("requires a title for a new dashboard", async () => {
    await expect(dryRun({ panels: [] })).rejects.toThrow(/needs a title/);
  });

  it("summarizes an edit with a panel diff", async () => {
    const preview = await dryRun(
      {
        dashboardId: "d1",
        title: "API overview",
        panels: [
          { ...metricPanel({ id: "a" }), title: "CPU load" },
          metricPanel({ id: "b", gridPos: { x: 12, y: 0, w: 12, h: 8 } }),
        ],
      },
      existing,
    );
    expect(preview.summary).toBe('Update dashboard "API": add 1 panel, change 1 panel, set "Title".');
    expect(preview.diff?.map((d) => d.path)).toEqual(["title", "panels.a.title", "panels.b"]);
    // Named by title, never by id.
    expect(preview.diff?.map((d) => d.label)).toEqual([
      "Title",
      "Panel CPU load > Title",
      "Panel CPU",
    ]);
  });

  it("refuses to move a dashboard to another system", async () => {
    await expect(dryRun({ dashboardId: "d1", systemId: "sys-2" }, existing)).rejects.toThrow(/cannot be changed/);
  });

  it("applies through the contract procedures and returns where to look at it", async () => {
    const calls: Array<{ method: string; input: unknown }> = [];
    const rpcClient = clientWith({ dashboard: existing, calls });
    const linked = createDashboardsProposeTool({
      registry: testRegistry(),
      baseUrl: () => "https://ops.example",
    });
    const result = await linked.execute({ input: { dashboardId: "d1", title: "New" }, principal, rpcClient });
    expect(result.links).toEqual({
      viewUrl: "https://ops.example/dashboards/d1",
      signInUrl: "https://ops.example/auth/login?returnTo=%2Fdashboards%2Fd1",
    });
    expect(result.layoutPreview).toContain("A = CPU");
    expect(result.visualInspection).toContain("never ask for");
    await tool.execute({ input: { title: "Fresh", systemId: "sys-1", teamId: "t1" }, principal, rpcClient });
    expect(calls).toEqual([
      { method: "updateDashboard", input: { id: "d1", title: "New" } },
      {
        method: "createDashboard",
        input: { title: "Fresh", description: undefined, systemId: "sys-1", teamId: "t1" },
      },
    ]);
  });
});

describe("dashboards.inspect", () => {
  const tool = createInspectDashboardTool({ baseUrl: () => "https://ops.example" });

  it("returns links, the layout and the inspection steps", async () => {
    const result = await tool.execute({
      input: { dashboardId: "d1" },
      principal,
      rpcClient: clientWith({ dashboard: { ...existing, visibility: "public" } }),
    });
    expect(tool.effect).toBe("read");
    expect(result.links).toEqual({
      viewUrl: "https://ops.example/dashboards/d1",
      signInUrl: "https://ops.example/auth/login?returnTo=%2Fdashboards%2Fd1",
      publicUrl: "https://ops.example/dashboards/public/d1",
    });
    expect(result.layoutPreview).toContain("A = CPU");
  });

  it("fails for a dashboard the user cannot view", async () => {
    await expect(
      tool.execute({ input: { dashboardId: "nope" }, principal, rpcClient: clientWith({ dashboard: null }) }),
    ).rejects.toThrow(/not found/);
  });
});

describe("appBaseUrl", () => {
  it("uses BASE_URL without a trailing slash", () => {
    expect(appBaseUrl({ env: { BASE_URL: "https://ops.example/" } })).toBe("https://ops.example");
    expect(appBaseUrl({ env: {} })).toBe("http://localhost:3000");
  });
});

describe("dashboards guidance", () => {
  it("is offered with the dashboard tools and names the discovery chain", () => {
    const [section] = buildDashboardsGuidance();
    expect(section.tools).toEqual(["dashboards.propose", "dashboards.getBuildingBlocks"]);
    for (const tool of [
      "dashboards.getBuildingBlocks",
      "dashboards.propose",
      "catalog.listSystems",
      "metricstream.listMetricNames",
      "dashboards.getDashboard",
      "dashboards.inspect",
    ]) {
      expect(section.body).toContain(`{{tool:${tool}}}`);
    }
  });

  it("describes thresholds as statuses and bar gauges as segmented", () => {
    const [section] = buildDashboardsGuidance();
    expect(section.body).toContain("ok = up, warn = degraded, down = down");
    expect(section.body).toContain("segmented");
    expect(section.body).not.toMatch(/gradient|primary|brand/i);
  });
});

describe("building blocks color vocabulary", () => {
  it("explains threshold colors as statuses, with a valid example", () => {
    const blocks = describeBuildingBlocks({ registry: testRegistry() });
    expect(blocks.thresholds?.colors).toContain("ok = up");
    expect(blocks.thresholds?.colors).not.toMatch(/gradient|primary|brand/i);
    expect(blocks.thresholds?.example.base).toBe("ok");
  });

  it("calls the bar gauge segmented, never a gradient", () => {
    const blocks = describeBuildingBlocks({ registry: testRegistry() });
    const bargauge = blocks.visualizations?.find(
      (v) => v.type === "dashboards.bargauge",
    );
    expect(bargauge?.description).toContain("segmented");
    const detail = describeBuildingBlockDetails({
      registry: testRegistry(),
      visualization: "dashboards.bargauge",
    });
    const schema = JSON.stringify(detail.visualizations?.[0]?.optionsSchema);
    expect(schema).toContain("segmented bars");
    for (const viz of blocks.visualizations ?? []) {
      expect(viz.description).not.toMatch(/gradient/i);
    }
  });
});

describe("describeBuildingBlocks: fits a model's result budget", () => {
  /** The test registry with `count` copies of its data source. */
  function registryWithSources({ count }: { count: number }) {
    const registry = createBuildingBlocksRegistry();
    const [source] = testRegistry().dataSources();
    for (let i = 0; i < count; i++) {
      registry.registerDataSource({ ...source, id: `plugin${i}.source` });
    }
    for (const widget of testRegistry().widgets()) registry.registerWidget(widget);
    return registry;
  }

  it("keeps the overview under the default budget with a dozen data sources", () => {
    // Over MCP the client's context window is unknown, so results are clamped
    // to MAX_TOOL_RESULT_CHARS. A clamped overview silently dropped panel
    // types and data sources, and agents then drafted without them.
    const blocks = describeBuildingBlocks({ registry: registryWithSources({ count: 12 }) });
    expect(JSON.stringify(blocks).length).toBeLessThan(MAX_TOOL_RESULT_CHARS);
    expect(blocks.visualizations?.map((v) => v.type)).toContain("dashboards.bargauge");
  });

  it("lists every panel type with its option names and allowed values", () => {
    const blocks = describeBuildingBlocks({ registry: testRegistry() });
    const types = blocks.visualizations?.map((v) => v.type) ?? [];
    expect(types).toEqual(
      Object.values(BUILTIN_VISUALIZATION_SPECS).map((s) => s.id),
    );
    const timeseries = blocks.visualizations?.find((v) => v.type === "dashboards.timeseries");
    expect(timeseries?.options).toContain("style: line|area|bars");
    expect(timeseries).not.toHaveProperty("optionsSchema");
  });

  it("describes one panel type in full on request", () => {
    const blocks = describeBuildingBlockDetails({
      registry: testRegistry(),
      visualization: "dashboards.bargauge",
    });
    expect(Object.keys(blocks)).toEqual(["visualizations"]);
    expect(JSON.stringify(blocks.visualizations?.[0]?.optionsSchema)).toContain("displayMode");
  });

  it("says when a requested id does not exist", () => {
    const blocks = describeBuildingBlockDetails({
      registry: testRegistry(),
      visualization: "dashboards.pie",
      dataSourceId: "nope.source",
    });
    expect(blocks.notFound).toContain('panel type "dashboards.pie"');
    expect(blocks.notFound).toContain('data source "nope.source"');
  });

  it("every detail answer fits the budget too", () => {
    for (const spec of Object.values(BUILTIN_VISUALIZATION_SPECS)) {
      const blocks = describeBuildingBlockDetails({
        registry: testRegistry(),
        visualization: spec.id,
      });
      expect(JSON.stringify(blocks).length).toBeLessThan(MAX_TOOL_RESULT_CHARS);
    }
  });
});
