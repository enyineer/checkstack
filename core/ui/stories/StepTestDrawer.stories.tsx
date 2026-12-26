import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import { Button } from "../src/components/Button";
import { StepBadge, StepTestDrawer } from "../src/components/step-editor";
import { pressToOpen } from "./support/play";

const meta: Meta<typeof StepTestDrawer> = {
  title: "Components/Editors/StepTestDrawer",
  component: StepTestDrawer,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "The shell of a step's test UI: heading, status badge, inputs, run buttons, result. Inline it sits in the step's editor; as a drawer it slides in from the right (a bottom sheet on a phone) and opens from a step badge.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof StepTestDrawer>;

const result = (
  <pre className="overflow-x-auto rounded border border-border bg-card p-2 text-xs">
    {`HTTP 200 in 142 ms\nextracted: token (masked), userId = u_42`}
  </pre>
);

export const Inline: Story = {
  render: () => (
    <div className="w-full max-w-[480px] max-w-full">
      <StepTestDrawer
        title="Test this step"
        description="Runs the flow up to here with your current settings."
        status={<StepBadge status="passed" durationMs={142} variableCount={2} />}
        actions={
          <>
            <Button size="sm" variant="secondary">
              Run up to this step
            </Button>
            <Button size="sm" variant="secondary">
              Run only this step
            </Button>
          </>
        }
        result={result}
      />
    </div>
  ),
};

const DrawerDemo: React.FC = () => {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <StepBadge status="failed" durationMs={900} onClick={() => setOpen(true)} />
      <StepTestDrawer
        variant="drawer"
        open={open}
        onOpenChange={setOpen}
        title="Get profile"
        description="Result of the last test run"
        status={<StepBadge status="failed" durationMs={900} />}
        result={result}
      />
    </>
  );
};

export const AsDrawer: Story = {
  render: () => <DrawerDemo />,
  play: pressToOpen({ name: /failed/i }),
};
