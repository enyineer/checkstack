import type { Meta, StoryObj } from "@storybook/react";
import { APP_DOC_SLUGS, docsPath } from "@checkstack/common";
import { FieldHelp } from "../src/components/FieldHelp";
import { FormRow } from "../src/components/FormRow";
import { Input } from "../src/components/Input";

const meta: Meta<typeof FieldHelp> = {
  title: "Components/Inputs/FieldHelp",
  component: FieldHelp,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "An 'i' toggletip next to a field label. Opens on click, Enter or Space; closes on Escape or an outside click. Keep essential instructions on the page itself.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof FieldHelp>;

export const Full: Story = {
  args: {
    subject: "Trigger filter",
    help: {
      summary:
        "Only start a run when the event matches. Leave empty to react to every event.",
      details:
        "Pick a field, an operator and a value. The builder writes a bare expression for you (no {{ }}).",
      example: 'trigger.payload.severity == "critical"',
      docsPath: docsPath({ slug: APP_DOC_SLUGS.automations }),
    },
  },
  render: (args) => (
    <div className="flex items-center gap-1 p-8">
      <span className="text-sm font-medium">Filter</span>
      <FieldHelp {...args} />
    </div>
  ),
};

export const SummaryOnly: Story = {
  args: {
    subject: "Enabled",
    help: { summary: "Turns the automation on or off without deleting it." },
  },
  render: (args) => (
    <div className="flex items-center gap-1 p-8">
      <span className="text-sm font-medium">Enabled</span>
      <FieldHelp {...args} />
    </div>
  ),
};

export const WithinAForm: Story = {
  args: { subject: "Run as", help: { summary: "Service account to run as." } },
  render: () => (
    <div className="max-w-sm space-y-1 p-8">
      <FormRow
        label="Run as"
        htmlFor="run-as"
        hint="The service account whose permissions the automation uses."
        more={{
          summary: "Pick an account whose roles cover every action you use.",
          example: "automation-bot",
        }}
      >
        <Input id="run-as" placeholder="Pick an account" />
      </FormRow>
    </div>
  ),
};
