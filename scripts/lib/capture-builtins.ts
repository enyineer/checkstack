import { testPluginMetadata } from "../../core/common/src/plugin-metadata.ts";
import { createWidgetTypeRegistry } from "../../core/status-page-backend/src/widget-registry";
import { registerContentWidgets } from "../../core/status-page-backend/src/content-widgets";
import { registerBuiltinTriggers } from "../../core/automation-backend/src/builtin-triggers";
import type { DefinedTrigger } from "../../core/automation-backend-api/src/action-types";
import { definePluginMetadata } from "../../core/common/src/index.ts";
import {
  logAction,
  notifyUserAction,
} from "../../core/automation-backend/src/builtin-actions";
import { registerBuiltinDeriveSourceTypes } from "../../core/telemetry-backend/src/derive-sources";
import { CORE_DASHBOARD_WIDGETS } from "../../core/dashboards-backend/src/building-blocks";

/** The registry entries the platform seeds itself, with their config versions. */
export async function captureBuiltins(): Promise<
  Record<string, Array<{ id: string; version?: number | null }>>
> {
  const widgets = createWidgetTypeRegistry();
  registerContentWidgets(widgets);

  const triggers: DefinedTrigger[] = [];
  registerBuiltinTriggers({
    problemGates: { gateOf: () => {} },
    pluginMetadata: definePluginMetadata(testPluginMetadata({ pluginId: "automation" })),
    registerTrigger: (trigger) => {
      triggers.push(trigger);
    },
  });

  const sources: Array<{ id: string }> = [];
  registerBuiltinDeriveSourceTypes({
    point: {
      register: (definition: { id: string }) =>
        sources.push(definition),
    } as never,
  });

  return {
    "statuspage.content-widgets": widgets
      .list()
      .map((widget) => ({ id: widget.qualifiedId })),
    "automation.builtin-triggers": triggers.map((trigger) => ({
      id: trigger.id,
      version: trigger.config?.version ?? null,
    })),
    "automation.builtin-actions": [logAction, notifyUserAction].map(
      (action) => ({ id: action.id, version: action.config.version }),
    ),
    "telemetry.derive-sources": sources.map((source) => ({ id: source.id })),
    "dashboards.core-home-widgets": CORE_DASHBOARD_WIDGETS.map((widget) => ({
      id: widget.id,
    })),
  };
}
