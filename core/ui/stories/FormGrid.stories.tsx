import type { Meta, StoryObj } from "@storybook/react";
import { KeyRound, Server } from "lucide-react";
import { useState } from "react";
import { Button } from "../src/components/Button";
import { DurationInput } from "../src/components/DurationInput";
import { FormGrid, FormGridAction, FormRow } from "../src/components/FormRow";
import { Input } from "../src/components/Input";
import { NumberInput } from "../src/components/NumberInput";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../src/components/Select";
import { SuggestInput } from "../src/components/SuggestInput";
import { TemplateValueInput } from "../src/components/TemplateValueInput";
import { TimeOfDayInput } from "../src/components/TimeOfDayInput";

const meta: Meta<typeof FormGrid> = {
  title: "Components/Inputs/FormGrid",
  component: FormGrid,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "Multi-column form layout. Its `FormRow` children share row tracks through CSS subgrid, so labels, controls and help line up across columns whatever the icon, hint or error text. The Storybook runner measures it: rows side by side must share their control top.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof FormGrid>;

/**
 * Deliberately mismatched: an icon in one label, a long hint on one row, an
 * error on another, a short one on a third. The controls still share one line.
 */
export const MismatchedLabelsHintsAndIcons: Story = {
  render: () => {
    const Demo = () => {
      const [duration, setDuration] = useState<{ seconds?: number }>({ seconds: 30 });
      const [header, setHeader] = useState("Accept");
      return (
        <div className="max-w-3xl bg-card p-4">
          <FormGrid>
            <FormRow label="Secret" icon={<KeyRound className="h-3.5 w-3.5" />} htmlFor="fg-secret">
              <Input id="fg-secret" defaultValue="api-token" />
            </FormRow>
            <FormRow
              label="Header"
              htmlFor="fg-header"
              hint="A long hint that wraps onto a second line in a narrow column, pushing nothing else down."
            >
              <SuggestInput
                id="fg-header"
                value={header}
                onValueChange={setHeader}
                suggestions={["Accept", "Authorization", "Content-Type"]}
              />
            </FormRow>
            <FormRow label="Host" icon={<Server className="h-3.5 w-3.5" />} htmlFor="fg-host" error="Enter a host name.">
              <Input id="fg-host" invalid defaultValue="" />
            </FormRow>
            <FormRow label="Kind" htmlFor="fg-kind" hint="How the value is sent.">
              <Select defaultValue="a">
                <SelectTrigger id="fg-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="a">Plain</SelectItem>
                  <SelectItem value="b">Bearer</SelectItem>
                </SelectContent>
              </Select>
            </FormRow>
            <FormRow label="Retries" htmlFor="fg-retries">
              <NumberInput id="fg-retries" value={3} onValueChange={() => {}} />
            </FormRow>
            <FormRow label="Timeout" htmlFor="fg-timeout">
              <DurationInput id="fg-timeout" value={duration} onValueChange={(next) => setDuration(next ?? {})} />
            </FormRow>
            <FormRow label="Quiet from" htmlFor="fg-quiet">
              <TimeOfDayInput id="fg-quiet" value="22:00" onValueChange={() => {}} />
            </FormRow>
            <FormRow label="Value" htmlFor="fg-value" hint="Short">
              <TemplateValueInput id="fg-value" value="" onValueChange={() => {}} ariaLabel="Value" />
            </FormRow>
          </FormGrid>
        </div>
      );
    };
    return <Demo />;
  },
};

export const ThreeColumns: Story = {
  render: () => (
    <div className="max-w-4xl bg-card p-4">
      <FormGrid columns={3}>
        <FormRow label="Rotate every" htmlFor="fg3-length">
          <NumberInput id="fg3-length" value={1} onValueChange={() => {}} />
        </FormRow>
        <FormRow label="Unit" htmlFor="fg3-unit" hint="Days, weeks or hours.">
          <Select defaultValue="days">
            <SelectTrigger id="fg3-unit">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="days">Days</SelectItem>
            </SelectContent>
          </Select>
        </FormRow>
        <FormRow label="Handoff at" htmlFor="fg3-handoff">
          <TimeOfDayInput id="fg3-handoff" value="09:00" onValueChange={() => {}} />
        </FormRow>
      </FormGrid>
    </div>
  ),
};

/** A button next to filters sits on the same line as the controls. */
export const WithAction: Story = {
  render: () => (
    <div className="max-w-3xl bg-card p-4">
      <FormGrid columns={3}>
        <FormRow label="Channel" htmlFor="fga-channel">
          <Input id="fga-channel" defaultValue="Slack" />
        </FormRow>
        <FormRow label="Status" htmlFor="fga-status" hint="Failures only">
          <Input id="fga-status" defaultValue="failure" />
        </FormRow>
        <FormGridAction>
          <Button variant="ghost" size="sm">
            Clear filters
          </Button>
        </FormGridAction>
      </FormGrid>
    </div>
  ),
};
