import React from "react";
import type { VisualizationOptionsEditorProps } from "@checkstack/dashboards-common";
import { MarkdownEditor } from "@checkstack/ui";
import {
  BarGaugeOptionsSchema,
  GaugeOptionsSchema,
  LogsOptionsSchema,
  StatOptionsSchema,
  StatusOptionsSchema,
  TableOptionsSchema,
  TextOptionsSchema,
  SectionOptionsSchema,
  DividerOptionsSchema,
  TimeSeriesOptionsSchema,
  parseOptions,
} from "../lib/viz-options";
import {
  NumberField,
  OptionGroup,
  ReducerField,
  SegmentedField,
  SelectField,
  ThresholdsField,
  ToggleField,
  UnitField,
} from "../components/option-fields";

/** Helper: typed options + a patch function writing back the raw record. */
function useTyped<T extends object>({
  schema,
  props,
}: {
  schema: Parameters<typeof parseOptions<T>>[0]["schema"];
  props: VisualizationOptionsEditorProps;
}): { o: T; set: (patch: Partial<T>) => void } {
  const o = parseOptions({ schema, options: props.options });
  return {
    o,
    set: (patch) => props.onChange({ ...props.options, ...o, ...patch }),
  };
}

const StandardFields: React.FC<{
  unit: string;
  decimals: number | undefined;
  onChange: (patch: { unit?: string; decimals?: number | undefined }) => void;
}> = ({ unit, decimals, onChange }) => (
  <OptionGroup title="Standard options">
    <UnitField value={unit} onChange={(u) => onChange({ unit: u })} />
    <NumberField
      label="Decimals"
      value={decimals}
      optional
      min={0}
      max={6}
      onChange={(d) => onChange({ decimals: d })}
    />
  </OptionGroup>
);

export const TimeSeriesOptionsEditor: React.FC<
  VisualizationOptionsEditorProps
> = (props) => {
  const { o, set } = useTyped({ schema: TimeSeriesOptionsSchema, props });
  return (
    <div className="space-y-4">
      <OptionGroup title="Graph style">
        <SegmentedField
          label="Style"
          value={o.style}
          options={[
            { id: "line", label: "Lines" },
            { id: "area", label: "Area" },
            { id: "bars", label: "Bars" },
          ]}
          onChange={(style) => set({ style })}
        />
        <ToggleField
          label="Stack series"
          checked={o.stacked}
          onChange={(stacked) => set({ stacked })}
        />
        {o.style !== "bars" && (
          <>
            <NumberField
              label="Line width"
              value={o.lineWidth}
              min={1}
              max={4}
              onChange={(v) => set({ lineWidth: v ?? 2 })}
            />
            <ToggleField
              label="Connect gaps"
              checked={o.connectNulls}
              onChange={(connectNulls) => set({ connectNulls })}
            />
          </>
        )}
        {o.style === "area" && (
          <NumberField
            label="Fill opacity (%)"
            value={o.fillOpacity}
            min={0}
            max={100}
            onChange={(v) => set({ fillOpacity: v ?? 18 })}
          />
        )}
      </OptionGroup>
      <OptionGroup title="Legend">
        <SegmentedField
          label="Placement"
          value={o.legend}
          options={[
            { id: "bottom", label: "Bottom" },
            { id: "right", label: "Right" },
            { id: "hidden", label: "Hidden" },
          ]}
          onChange={(legend) => set({ legend })}
        />
        <ToggleField
          label="Show mean / max / last"
          checked={o.legendValues}
          onChange={(legendValues) => set({ legendValues })}
        />
      </OptionGroup>
      <OptionGroup title="Axis">
        <NumberField
          label="Min"
          value={o.min}
          optional
          onChange={(min) => set({ min })}
        />
        <NumberField
          label="Max"
          value={o.max}
          optional
          onChange={(max) => set({ max })}
        />
      </OptionGroup>
      <StandardFields unit={o.unit} decimals={o.decimals} onChange={set} />
      <OptionGroup title="Thresholds">
        <ThresholdsField
          value={o.thresholds}
          onChange={(thresholds) => set({ thresholds })}
        />
        {o.thresholds.mode !== "none" && (
          <SegmentedField
            label="Show thresholds"
            value={o.thresholdDisplay}
            options={[
              { id: "off", label: "Off" },
              { id: "line", label: "Lines" },
              { id: "area", label: "Bands" },
            ]}
            onChange={(thresholdDisplay) => set({ thresholdDisplay })}
          />
        )}
      </OptionGroup>
    </div>
  );
};

export const StatOptionsEditor: React.FC<VisualizationOptionsEditorProps> = (
  props,
) => {
  const { o, set } = useTyped({ schema: StatOptionsSchema, props });
  return (
    <div className="space-y-4">
      <OptionGroup title="Value">
        <ReducerField
          value={o.reducer}
          onChange={(reducer) => set({ reducer })}
        />
        <SegmentedField
          label="Color mode"
          value={o.colorMode}
          options={[
            { id: "value", label: "Value" },
            { id: "background", label: "Background" },
            { id: "none", label: "None" },
          ]}
          onChange={(colorMode) => set({ colorMode })}
        />
        <ToggleField
          label="Show sparkline"
          checked={o.graphMode === "area"}
          onChange={(on) => set({ graphMode: on ? "area" : "none" })}
        />
      </OptionGroup>
      <StandardFields unit={o.unit} decimals={o.decimals} onChange={set} />
      <OptionGroup title="Thresholds">
        <ThresholdsField
          value={o.thresholds}
          onChange={(thresholds) => set({ thresholds })}
        />
      </OptionGroup>
    </div>
  );
};

export const GaugeOptionsEditor: React.FC<VisualizationOptionsEditorProps> = (
  props,
) => {
  const { o, set } = useTyped({ schema: GaugeOptionsSchema, props });
  return (
    <div className="space-y-4">
      <OptionGroup title="Value">
        <ReducerField
          value={o.reducer}
          onChange={(reducer) => set({ reducer })}
        />
        <NumberField
          label="Min"
          value={o.min}
          onChange={(v) => set({ min: v ?? 0 })}
        />
        <NumberField
          label="Max"
          value={o.max}
          onChange={(v) => set({ max: v ?? 100 })}
        />
      </OptionGroup>
      <StandardFields unit={o.unit} decimals={o.decimals} onChange={set} />
      <OptionGroup title="Thresholds">
        <ThresholdsField
          value={o.thresholds}
          onChange={(thresholds) => set({ thresholds })}
        />
      </OptionGroup>
    </div>
  );
};

export const BarGaugeOptionsEditor: React.FC<
  VisualizationOptionsEditorProps
> = (props) => {
  const { o, set } = useTyped({ schema: BarGaugeOptionsSchema, props });
  return (
    <div className="space-y-4">
      <OptionGroup title="Bars">
        <ReducerField
          value={o.reducer}
          onChange={(reducer) => set({ reducer })}
        />
        <SegmentedField
          label="Sort"
          value={o.sort}
          options={[
            { id: "desc", label: "Desc" },
            { id: "asc", label: "Asc" },
            { id: "none", label: "None" },
          ]}
          onChange={(sort) => set({ sort })}
        />
        <SegmentedField
          label="Display"
          value={o.displayMode}
          options={[
            // Stored value kept for existing panels; it renders segmented.
            { id: "gradient", label: "Segmented" },
            { id: "basic", label: "Solid" },
          ]}
          onChange={(displayMode) => set({ displayMode })}
        />
        <NumberField
          label="Min"
          value={o.min}
          onChange={(v) => set({ min: v ?? 0 })}
        />
        <NumberField
          label="Max"
          value={o.max}
          optional
          onChange={(max) => set({ max })}
        />
      </OptionGroup>
      <StandardFields unit={o.unit} decimals={o.decimals} onChange={set} />
      <OptionGroup title="Thresholds">
        <ThresholdsField
          value={o.thresholds}
          onChange={(thresholds) => set({ thresholds })}
        />
      </OptionGroup>
    </div>
  );
};

export const TableOptionsEditor: React.FC<VisualizationOptionsEditorProps> = (
  props,
) => {
  const { o, set } = useTyped({ schema: TableOptionsSchema, props });
  return (
    <div className="space-y-4">
      <OptionGroup title="Table">
        <ToggleField
          label="Show header"
          checked={o.showHeader}
          onChange={(showHeader) => set({ showHeader })}
        />
        <ReducerField
          value={o.reducer}
          onChange={(reducer) => set({ reducer })}
        />
      </OptionGroup>
      <StandardFields unit={o.unit} decimals={o.decimals} onChange={set} />
    </div>
  );
};

export const LogsOptionsEditor: React.FC<VisualizationOptionsEditorProps> = (
  props,
) => {
  const { o, set } = useTyped({ schema: LogsOptionsSchema, props });
  return (
    <OptionGroup title="Logs">
      <ToggleField
        label="Show time"
        checked={o.showTime}
        onChange={(showTime) => set({ showTime })}
      />
      <ToggleField
        label="Wrap lines"
        checked={o.wrapLines}
        onChange={(wrapLines) => set({ wrapLines })}
      />
      <SelectField
        label="Order"
        value={o.sortOrder}
        options={[
          { id: "desc", label: "Newest first" },
          { id: "asc", label: "Oldest first" },
        ]}
        onChange={(sortOrder) => set({ sortOrder })}
      />
    </OptionGroup>
  );
};

export const StatusOptionsEditor: React.FC<VisualizationOptionsEditorProps> = (
  props,
) => {
  const { o, set } = useTyped({ schema: StatusOptionsSchema, props });
  return (
    <OptionGroup title="Status">
      <SegmentedField
        label="Layout"
        value={o.layout}
        options={[
          { id: "grid", label: "Tiles" },
          { id: "list", label: "List" },
        ]}
        onChange={(layout) => set({ layout })}
      />
      <ToggleField
        label="Only show problems"
        checked={o.problemsOnly}
        onChange={(problemsOnly) => set({ problemsOnly })}
      />
    </OptionGroup>
  );
};

export const TextOptionsEditor: React.FC<VisualizationOptionsEditorProps> = (
  props,
) => {
  const { o, set } = useTyped({ schema: TextOptionsSchema, props });
  return (
    <OptionGroup title="Content">
      <MarkdownEditor
        value={o.markdown}
        onChange={(markdown) => set({ markdown })}
      />
    </OptionGroup>
  );
};

export const SectionOptionsEditor: React.FC<VisualizationOptionsEditorProps> = (
  props,
) => {
  const { o, set } = useTyped({ schema: SectionOptionsSchema, props });
  return (
    <OptionGroup title="Section">
      <p className="text-xs text-muted-foreground">
        The panel title is the heading; the description shows under it.
      </p>
      <SegmentedField
        label="Size"
        value={o.size}
        options={[
          { id: "sm", label: "Small" },
          { id: "md", label: "Medium" },
          { id: "lg", label: "Large" },
        ]}
        onChange={(size) => set({ size })}
      />
      <SegmentedField
        label="Align"
        value={o.align}
        options={[
          { id: "left", label: "Left" },
          { id: "center", label: "Center" },
        ]}
        onChange={(align) => set({ align })}
      />
      <ToggleField
        label="Line under heading"
        checked={o.rule}
        onChange={(rule) => set({ rule })}
      />
    </OptionGroup>
  );
};

export const DividerOptionsEditor: React.FC<VisualizationOptionsEditorProps> = (
  props,
) => {
  const { o, set } = useTyped({ schema: DividerOptionsSchema, props });
  return (
    <OptionGroup title="Divider">
      <p className="text-xs text-muted-foreground">
        A panel title, if set, is shown as a label in the middle of the line.
      </p>
      <SegmentedField
        label="Line"
        value={o.style}
        options={[
          { id: "solid", label: "Solid" },
          { id: "dashed", label: "Dashed" },
          { id: "dotted", label: "Dotted" },
        ]}
        onChange={(style) => set({ style })}
      />
      <SegmentedField
        label="Color"
        value={o.tone}
        options={[
          { id: "subtle", label: "Subtle" },
          { id: "accent", label: "Accent" },
        ]}
        onChange={(tone) => set({ tone })}
      />
    </OptionGroup>
  );
};
