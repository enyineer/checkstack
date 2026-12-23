import React, { useMemo } from "react";
import {
  TimeSeriesChart,
  formatDate,
  formatMetricUnitValue,
  formatPercent,
} from "@checkstack/ui";
import { toTrendSeries } from "./sloTrend.logic";

interface Snapshot {
  date: Date;
  availabilityPercent: number;
  budgetRemainingPercent: number;
}

interface SloTrendChartProps {
  snapshots: Snapshot[];
  target: number;
}

const CHART_HEIGHT = 200;

/**
 * SLO availability trend from daily snapshots, on the shared honest
 * `TimeSeriesChart` (straight segments, flat tint, token colours) with the SLO
 * target as the dashed reference line. The y-axis does not include zero: an
 * availability of 99.2-99.9% would otherwise flatten into a line at the top.
 * Axis ticks use compact percentages; the tooltip keeps three decimals so a
 * 99.987% day is distinguishable from 100%.
 */
export const SloTrendChart: React.FC<SloTrendChartProps> = ({
  snapshots,
  target,
}) => {
  const points = useMemo(() => toTrendSeries({ snapshots }), [snapshots]);

  if (points.length === 0) {
    return (
      <div className="text-sm text-muted-foreground text-center py-8">
        No daily snapshot data available yet
      </div>
    );
  }

  return (
    <TimeSeriesChart
      primary={{ id: "availability", label: "Availability", points }}
      referenceLine={{ value: target, label: `Target ${target}%`, tone: "danger" }}
      zeroFloor={false}
      maxValue={100}
      height={CHART_HEIGHT}
      yTicks={3}
      formatY={(value) => formatMetricUnitValue({ value, unit: "%" })}
      formatTooltipY={(value) =>
        formatPercent(value, { alreadyPercent: true, fractionDigits: 3 })
      }
      formatX={(x) => formatDate(new Date(x))}
      ariaLabel={`Availability trend over ${points.length} daily snapshots against a ${target}% target`}
    />
  );
};
