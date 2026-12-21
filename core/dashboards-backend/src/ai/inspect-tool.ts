import { z } from "zod";
import {
  DashboardsApi,
  dashboardsAccess } from "@checkstack/dashboards-common";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import { renderLayoutPreview } from "./draft-validation";
import {
  VISUAL_INSPECTION_STEPS,
  dashboardViewLinks,
  type DashboardViewLinks,
} from "./view-links";

export const InspectDashboardInputSchema = z.object({
  dashboardId: z.string().min(1).describe("The dashboard to inspect"),
});
export type InspectDashboardInput = z.infer<typeof InspectDashboardInputSchema>;

export interface InspectDashboardResult {
  title: string;
  panelCount: number;
  links: DashboardViewLinks;
  /** Text picture of the grid, one letter per panel. */
  layoutPreview: string;
  /** How to check it in a browser tool. */
  visualInspection: string;
}

/**
 * `dashboards.inspect` - the links to open a dashboard in a browser tool, the
 * steps to check it visually, and a text picture of its layout (for agents
 * without vision). Reads the dashboard as the user, so it only answers for
 * dashboards the user can view.
 */
export function createInspectDashboardTool({
  baseUrl,
}: {
  baseUrl: () => string;
}): RegisteredAiTool<InspectDashboardInput, InspectDashboardResult> {
  return {
    name: "dashboards.inspect",
    title: "Inspect a dashboard",
    description:
      "Look at a dashboard you built or changed: returns a text picture of its layout, the URL to open it in a browser tool (plus a sign-in link that returns to it, and a public link for public dashboards) and the steps to check it visually with a screenshot. Find the dashboard id with {{tool:dashboards.listDashboards}}.",
    effect: "read",
    input: InspectDashboardInputSchema,
    requiredAccessRules: [
      dashboardsAccess.dashboard.read.qualifiedId,
    ],
    async execute({ input, rpcClient }) {
      const dashboard = await rpcClient
        .forPlugin(DashboardsApi)
        .getDashboard({ id: input.dashboardId });
      if (!dashboard) {
        throw new Error(
          `Dashboard ${input.dashboardId} was not found or you cannot view it. Find ids with dashboards_listDashboards.`,
        );
      }
      return {
        title: dashboard.title,
        panelCount: dashboard.panels.length,
        links: dashboardViewLinks({ baseUrl: baseUrl(), dashboard }),
        layoutPreview: renderLayoutPreview({ panels: dashboard.panels }),
        visualInspection: VISUAL_INSPECTION_STEPS,
      };
    },
  };
}
