import React from "react";
import { Type } from "lucide-react";
import type { VisualizationProps } from "@checkstack/dashboards-common";
import { Markdown } from "@checkstack/ui";
import { TextOptionsSchema, parseOptions } from "../lib/viz-options";
import { PanelMessage } from "../components/option-fields";

/** Static markdown (runbook links, notes, section intros). */
export const TextViz: React.FC<VisualizationProps> = ({ options: raw }) => {
  const options = parseOptions({ schema: TextOptionsSchema, options: raw });
  if (!options.markdown.trim()) {
    return (
      <PanelMessage
        icon={<Type className="h-6 w-6" />}
        title="Empty text panel"
        description="Edit the panel to add markdown."
      />
    );
  }
  return (
    <div className="h-full min-h-0 w-full overflow-auto">
      <Markdown size="sm">{options.markdown}</Markdown>
    </div>
  );
};
