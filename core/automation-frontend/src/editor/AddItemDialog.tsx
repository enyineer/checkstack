import React from "react";
import { Plus } from "lucide-react";
import {
  Button,
  StepTypePicker,
  StepTypePickerDisclosure,
  useSeedFormOnOpen,
  type StepTypePickerTab,
} from "@checkstack/ui";
import type { Target, TargetDimension } from "@checkstack/automation-common";
import { useAutomationRegistry } from "./registry-context";
import { TargetPicker } from "./target/TargetPicker";
import { allOutcomeDimensions, hasInclude } from "./outcomes.logic";
import {
  ADD_ITEM_SOURCES,
  outcomeTargetFilter,
  defaultTabFor,
  tabsForAddPoint,
  type AddItem,
  type AddItemFilter,
  type AddItemSourceContext,
  type AddPayload,
  type AddPoint,
} from "./add-dialog.logic";

const DIALOG_TITLE: Record<AddPoint, string> = {
  triggers: "Add trigger",
  conditions: "Add condition",
  actions: "Add step",
};

const DIALOG_DESCRIPTION: Record<AddPoint, string> = {
  triggers:
    "Outcomes: something happened to a system. Events: everything Checkstack records, for special cases.",
  conditions: "Pick what must be true before the steps run.",
  actions: "Pick what happens next.",
};

export interface AddItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where the dialog was opened; decides the tabs and the preselected one. */
  addPoint: AddPoint;
  /** Called with the picked item; the dialog closes itself afterwards. */
  onAdd: (payload: AddPayload) => void;
  /** Extra narrowing on top of the target-first filter. */
  filters?: readonly AddItemFilter[];
  /**
   * Renders the optional target-first picker of the Outcomes tab. Injected
   * so tests can render the dialog without the RPC client.
   */
  renderTargetPicker?: (props: {
    value: Target | null;
    onChange: (next: Target | null) => void;
    dimensions: readonly TargetDimension[];
  }) => React.ReactNode;
}

/** The connected target picker, compact, without the live preview. */
const defaultRenderTargetPicker: NonNullable<AddItemDialogProps["renderTargetPicker"]> = ({
  value,
  onChange,
  dimensions,
}) => (
  <TargetPicker
    label="About"
    hint="Pick systems first to see only the outcomes that apply to them."
    value={value}
    onChange={onChange}
    dimensions={dimensions}
  />
);

/**
 * The editor's single Add dialog, opened from every add point with the right
 * tab preselected. The dialog itself is the shared `StepTypePicker` (search,
 * tabs, listbox, preview, keyboard); this wrapper supplies the automation
 * catalog and the optional target-first narrowing of the Outcomes tab.
 */
export const AddItemDialog: React.FC<AddItemDialogProps> = (props) => {
  const { triggers, actions, outcomes, artifactTypes } = useAutomationRegistry();
  return (
    <AddItemDialogView
      {...props}
      triggers={triggers}
      actions={actions}
      outcomes={outcomes}
      results={artifactTypes}
    />
  );
};

/** The dialog itself, fed the registry catalog (rendered directly in tests). */
export const AddItemDialogView: React.FC<
  AddItemDialogProps & AddItemSourceContext
> = ({
  open,
  onOpenChange,
  addPoint,
  onAdd,
  filters,
  triggers,
  actions,
  outcomes,
  results,
  renderTargetPicker = defaultRenderTargetPicker,
}) => {
  const context = React.useMemo(
    () => ({ triggers, actions, outcomes, results, addPoint }),
    [triggers, actions, outcomes, results, addPoint],
  );
  const specs = React.useMemo(
    () => tabsForAddPoint({ addPoint, context }),
    [addPoint, context],
  );
  // Optional target-first filter of the Outcomes tab; carried into the item.
  const [target, setTarget] = React.useState<Target | undefined>();
  const [targetOpen, setTargetOpen] = React.useState(false);
  const outcomeDimensions = React.useMemo(
    () => allOutcomeDimensions(triggers, outcomes),
    [triggers, outcomes],
  );

  // Reopen with no target picked.
  useSeedFormOnOpen(open, () => {
    setTarget(undefined);
    setTargetOpen(false);
  });

  const allFilters = React.useMemo(
    () => [...(filters ?? []), outcomeTargetFilter(target)],
    [filters, target],
  );
  const tabs = React.useMemo<StepTypePickerTab<AddItem>[]>(
    () =>
      specs.map((spec) => ({
        id: spec.id,
        label: spec.label,
        searchFor: spec.searchFor,
        emptyText: spec.emptyText,
        options: ADD_ITEM_SOURCES[spec.id](context),
      })),
    [specs, context],
  );

  const add = (item: AddItem) => {
    const payload = item.payload;
    // An outcome picked target-first starts with that target.
    if (
      hasInclude(target) &&
      (payload.type === "outcome-trigger" || payload.type === "outcome-condition")
    ) {
      onAdd({ ...payload, target });
    } else onAdd(payload);
  };

  return (
    <StepTypePicker<AddItem>
      open={open}
      onOpenChange={onOpenChange}
      title={DIALOG_TITLE[addPoint]}
      description={DIALOG_DESCRIPTION[addPoint]}
      tabs={tabs}
      defaultTab={defaultTabFor({ addPoint, context })}
      onPick={add}
      narrow={({ option }) => allFilters.every((keep) => keep(option))}
      renderBeforeList={({ tabId }) =>
        tabId === "outcomes" && outcomeDimensions.length > 0 ? (
          <StepTypePickerDisclosure
            label={
              hasInclude(target)
                ? "Only what fits the systems you picked"
                : "Pick the systems first, if you like"
            }
            open={targetOpen}
            onOpenChange={setTargetOpen}
          >
            {renderTargetPicker({
              value: target ?? null,
              onChange: (next) => setTarget(next ?? undefined),
              dimensions: outcomeDimensions,
            })}
          </StepTypePickerDisclosure>
        ) : undefined
      }
    />
  );
};

/**
 * The "+ Add ..." button of an add point, with its dialog. Outline, small,
 * leading plus, the same at every add point.
 */
export const AddItemButton: React.FC<{
  label: string;
  addPoint: AddPoint;
  disabled?: boolean;
  onAdd: (payload: AddPayload) => void;
}> = ({ label, addPoint, disabled, onAdd }) => {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled}
        className="h-7 text-xs"
        onClick={() => setOpen(true)}
      >
        <Plus className="mr-1 h-3 w-3" />
        {label}
      </Button>
      <AddItemDialog open={open} onOpenChange={setOpen} addPoint={addPoint} onAdd={onAdd} />
    </>
  );
};
