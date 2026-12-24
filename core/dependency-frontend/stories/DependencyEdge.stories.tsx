import type { Meta, StoryObj } from "@storybook/react";
import { ReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  DependencyEdgeComponent,
  type DependencyEdge,
} from "../src/components/canvas/DependencyEdge";
import {
  SystemNodeComponent,
  type SystemNode,
} from "../src/components/canvas/SystemNode";

/** The dependency map's canvas parts, drawn from plain data. */
const meta: Meta = {
  title: "Dependencies/Map",
  parameters: { layout: "fullscreen" },
};
export default meta;

const node = ({
  id,
  x,
  y,
  status = "up",
}: {
  id: string;
  x: number;
  y: number;
  status?: SystemNode["data"]["status"];
}): SystemNode => ({
  id,
  type: "system",
  position: { x, y },
  data: {
    label: id,
    systemId: id,
    status,
    upstreamCount: x === 0 ? 1 : 0,
    downstreamCount: x === 0 ? 0 : 1,
    canManage: true,
  },
});

const edge = (
  source: string,
  target: string,
  data: DependencyEdge["data"],
): DependencyEdge => ({
  id: `${source}-${target}`,
  source,
  target,
  type: "dependency",
  data,
});

/** Lines cross in the middle, where the labels are: no line runs through a label. */
export const CrossingLabeledEdges: StoryObj = {
  render: () => (
    <div className="h-96 bg-background">
      <ReactFlow<SystemNode, DependencyEdge>
        fitView
        proOptions={{ hideAttribution: true }}
        nodeTypes={{ system: SystemNodeComponent }}
        edgeTypes={{ dependency: DependencyEdgeComponent }}
        nodes={[
          node({ id: "checkout", x: 0, y: 0 }),
          node({ id: "search", x: 0, y: 220 }),
          node({ id: "ledger", x: 420, y: 0, status: "down" }),
          node({ id: "payments", x: 420, y: 220 }),
        ]}
        edges={[
          edge("checkout", "payments", { impactType: "critical", transitive: false, label: "charges" }),
          edge("search", "ledger", { impactType: "degraded", transitive: true, label: "a long note about invoices" }),
        ]}
      />
    </div>
  ),
};
