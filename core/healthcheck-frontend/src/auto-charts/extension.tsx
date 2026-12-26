/**
 * Auto-chart slot extension registration.
 *
 * Registers the AutoChartGrid as a diagram extension that renders
 * for all strategies that have schema metadata.
 */

import { createSlotExtension } from "@checkstack/frontend-api";
import { AnomalyApi } from "@checkstack/anomaly-common";
import { HealthCheckApi } from "../api";
import {
  HealthCheckDiagramSlot,
  type HealthCheckDiagramSlotContext,
} from "@checkstack/healthcheck-common";
import { AutoChartGrid } from "./AutoChartGrid";

/**
 * Extension that renders auto-generated charts for any strategy.
 *
 * Unlike custom chart extensions that filter by strategy ID, this extension
 * renders for all strategies and lets AutoChartGrid decide what to display
 * based on the schema metadata.
 */
export const autoChartExtension = createSlotExtension(HealthCheckDiagramSlot, {
  id: "healthcheck.auto-charts",
  // The grid needs the strategy and collector schemas; the baselines (the
  // Expected band) and the configuration (assertion seeds) are overlays.
  reads: [HealthCheckApi.contract.getStrategies, HealthCheckApi.contract.getCollectors],
  optionalReads: [
    AnomalyApi.contract.getAnomalyBaselines,
    HealthCheckApi.contract.getConfigurations,
  ],
  component: (context: HealthCheckDiagramSlotContext) => {
    return <AutoChartGrid context={context} />;
  },
});
