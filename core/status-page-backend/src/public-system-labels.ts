import type { StatusPageLayout } from "@checkstack/status-page-common";
import type { WidgetTypeRegistry } from "./widget-registry";

/**
 * The public system labels the page's blocks declare, merged in block order
 * (the first block to name a system wins), so every block of the page shows a
 * system under ONE name. A block whose widget does not declare labels, or whose
 * config the widget cannot read, contributes none; blank labels are ignored.
 */
export function pagePublicSystemLabels({
  layout,
  registry,
}: {
  layout: StatusPageLayout;
  registry: Pick<WidgetTypeRegistry, "get">;
}): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const block of layout) {
    const widget = registry.get(block.type);
    if (!widget?.publicSystemLabels) continue;
    try {
      for (const [systemId, label] of Object.entries(
        widget.publicSystemLabels({ config: block.config }),
      )) {
        const trimmed = label.trim();
        if (trimmed !== "" && labels[systemId] === undefined) {
          labels[systemId] = trimmed;
        }
      }
    } catch {
      // A malformed block config simply names no systems.
    }
  }
  return labels;
}
