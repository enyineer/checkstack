import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { FormRow } from "../src/components/FormRow";
import { SuggestInput } from "../src/components/SuggestInput";
import { pressToOpen } from "./support/play";

const meta: Meta<typeof SuggestInput> = {
  title: "Components/Inputs/SuggestInput",
  component: SuggestInput,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof SuggestInput>;

/** Free text with suggestions; replaces a native datalist, which breaks alignment. */
export const HeaderName: Story = {
  render: () => {
    const Demo = () => {
      const [value, setValue] = useState("");
      return (
        <div className="max-w-xs">
          <FormRow label="Header name" htmlFor="suggest-header">
            <SuggestInput
              id="suggest-header"
              value={value}
              onValueChange={setValue}
              placeholder="Name"
              suggestions={["Accept", "Authorization", "Content-Type", "User-Agent", "X-API-Key"]}
            />
          </FormRow>
        </div>
      );
    };
    return <Demo />;
  },
  play: pressToOpen({ name: "Header name", role: "combobox" }),
};
