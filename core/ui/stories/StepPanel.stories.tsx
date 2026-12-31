import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import { ActionCard } from "../src/components/ActionCard";
import {
  STEP_SELECTED_CLASS,
  StepPanelLayout,
  StepPanelPortal,
  StepPanelProvider,
  useStepPanelItem,
} from "../src/components/step-editor";

const meta: Meta = {
  title: "Components/Editors/StepPanel",
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "The detail panel of a step editor. Selecting a row opens its editor docked to the right on wide screens and in a bottom sheet on narrow ones; the row keeps rendering its own body and portals it into the panel. Escape closes the top level and returns focus to the row.",
      },
    },
  },
};

export default meta;
type Story = StoryObj;

const Row: React.FC<{ id: string; title: string; children?: React.ReactNode }> = ({
  id,
  title,
  children,
}) => {
  const panel = useStepPanelItem({ itemId: `step:${id}`, rowId: id });
  return (
    <>
      <ActionCard
        id={id}
        title={title}
        onOpenSheet={panel.open}
        selected={panel.selected}
        className={panel.selected ? STEP_SELECTED_CLASS : undefined}
      />
      <StepPanelPortal item={panel} title={title} description="Step">
        <p className="text-sm">The editor of {title} goes here.</p>
        {children}
      </StepPanelPortal>
    </>
  );
};

export const Default: Story = {
  render: () => (
    <StepPanelProvider>
      <StepPanelLayout storageKey="storybook.step-panel.width">
        <div className="space-y-2">
          <Row id="login" title="Log in" />
          <Row id="profile" title="Get profile" />
          <Row id="logout" title="Log out" />
        </div>
      </StepPanelLayout>
    </StepPanelProvider>
  ),
};
