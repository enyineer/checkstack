import { DashboardTemplatePanelsSlot } from "@checkstack/dashboards-common";
import { extensionScope } from "@checkstack/frontend-api";
import {
  pluginMetadata,
  sloObjectivesDataSourceSpec,
} from "@checkstack/slo-common";

const ext = extensionScope({ plugin: pluginMetadata });
const SLO = sloObjectivesDataSourceSpec.dataSourceId;

/** The SLO panel of the dashboards "Service overview" starter template. */
export const sloOverviewTemplatePanels = ext.metadata(
  DashboardTemplatePanelsSlot,
  {
    id: "dashboard.template.overview",
    metadata: {
      templateId: "overview",
      panels: [
        {
          id: "p-slo",
          type: "dashboards.bargauge",
          title: "SLO availability",
          gridPos: { x: 12, y: 0, w: 12, h: 8 },
          queries: [
            {
              refId: "A",
              dataSourceId: SLO,
              query: { mode: "availability" },
              hidden: false,
            },
          ],
          options: {
            unit: "percent",
            decimals: 3,
            reducer: "last",
            min: 90,
            max: 100,
          },
        },
      ],
    },
  },
);
