import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import { ActionCard } from "../src/components/ActionCard";
import { Button } from "../src/components/Button";
import { StepBadge, StepList, useStepList } from "../src/components/step-editor";

interface Step {
  id: string;
  name: string;
  summary: string;
}

const meta: Meta<typeof StepList> = {
  title: "Components/Editors/StepList",
  component: StepList,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "Reorderable list of step cards. Reorder by dragging the handle, by keyboard (focus the handle, press Space, use the arrow keys, Space again), or with the Move up / Move down buttons, which work on every viewport. Moves are announced to screen readers.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof StepList>;

const initial: Step[] = [
  { id: "login", name: "Log in", summary: "POST /login" },
  { id: "profile", name: "Get profile", summary: "GET /me" },
  { id: "logout", name: "Log out", summary: "POST /logout" },
];

const Demo: React.FC<{ disabled?: boolean; start?: Step[] }> = ({
  disabled,
  start = initial,
}) => {
  const [steps, setSteps] = React.useState(start);
  const list = useStepList<Step>({
    steps,
    onStepsChange: setSteps,
    keyPrefix: "story",
    noun: "Step",
    cloneStep: ({ step }) => ({ ...step, id: `${step.id}-copy`, name: `${step.name} copy` }),
    getLabel: ({ step }) => step.name,
  });
  return (
    <div className="w-[640px] max-w-full space-y-3">
      <StepList
        list={list}
        disabled={disabled}
        emptyState={
          <p className="text-xs italic text-muted-foreground">No steps yet. Add one below.</p>
        }
        renderStep={({
          step,
          index,
          stepKey,
          dragHandleProps,
          reorder,
          onDelete,
          onDuplicate,
        }) => (
          <ActionCard
            id={stepKey}
            title={step.name}
            summary={step.summary}
            category={`Step ${index + 1}`}
            icon="Globe"
            dragHandleProps={dragHandleProps}
            reorder={reorder}
            onDelete={disabled ? undefined : onDelete}
            actions={onDuplicate ? [{ label: "Duplicate", icon: "Copy", onClick: onDuplicate }] : []}
            trailing={
              <StepBadge
                status={index === 1 ? "failed" : "passed"}
                durationMs={142 + index * 300}
                variableCount={index === 0 ? 2 : undefined}
              />
            }
            onOpenSheet={() => {}}
          />
        )}
      />
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled}
        onClick={() =>
          list.append({
            id: `step-${steps.length + 1}`,
            name: `Step ${steps.length + 1}`,
            summary: "GET /",
          })
        }
      >
        Add step
      </Button>
    </div>
  );
};

export const Default: Story = { render: () => <Demo /> };
export const Empty: Story = { render: () => <Demo start={[]} /> };
export const ReadOnly: Story = { render: () => <Demo disabled /> };
