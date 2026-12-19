import type { Meta, StoryObj } from "@storybook/react";
import { StepVariablesPanel } from "../src/components/step-editor";

const meta: Meta<typeof StepVariablesPanel> = {
  title: "Components/Editors/StepVariablesPanel",
  component: StepVariablesPanel,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "Variables extracted by the steps, grouped by step, with the values of the last test run. Sensitive variables are always masked. Copy puts the `${{ steps.<id>.<name> }}` reference on the clipboard.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof StepVariablesPanel>;

const groups = [
  {
    stepId: "login",
    title: "Log in",
    variables: [
      { name: "token", type: "string", sensitive: true },
      { name: "statusCode", type: "number" },
    ],
  },
  {
    stepId: "get-profile",
    title: "Get profile",
    variables: [{ name: "userId", type: "string" }],
  },
];

export const AfterARun: Story = {
  render: () => (
    <div className="w-[360px] max-w-full">
      <StepVariablesPanel
        groups={groups}
        values={{ login: { token: "tok_live_abc", statusCode: 200 }, "get-profile": { userId: "u_42" } }}
      />
    </div>
  ),
};

export const BeforeTheFirstRun: Story = {
  render: () => (
    <div className="w-[360px] max-w-full">
      <StepVariablesPanel groups={groups} />
    </div>
  ),
};

export const NoVariables: Story = {
  render: () => (
    <div className="w-[360px] max-w-full">
      <StepVariablesPanel groups={[]} />
    </div>
  ),
};
