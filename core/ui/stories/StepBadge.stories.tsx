import type { Meta, StoryObj } from "@storybook/react";
import { StepBadge } from "../src/components/step-editor";

const meta: Meta<typeof StepBadge> = {
  title: "Components/Editors/StepBadge",
  component: StepBadge,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "A step's last run at a glance: status (glyph and word), duration and the number of extracted variables. Pass `onClick` to make it a button that opens the step's test result.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof StepBadge>;

export const AllStates: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-2">
      <StepBadge status="passed" durationMs={142} variableCount={3} />
      <StepBadge status="failed" durationMs={2100} />
      <StepBadge status="skipped" />
      <StepBadge status="running" />
      <StepBadge status="notRun" />
      <StepBadge status="passed" durationMs={64_000} variableCount={1} onClick={() => {}} />
    </div>
  ),
};
