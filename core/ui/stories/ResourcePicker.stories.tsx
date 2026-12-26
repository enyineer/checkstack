import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";

import { ResourcePicker } from "../src/components/ResourcePicker";
import { Label } from "../src/components/Label";
import { pressToOpen } from "./support/play";

const meta: Meta<typeof ResourcePicker> = {
  title: "Components/Inputs/ResourcePicker",
  component: ResourcePicker,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof ResourcePicker>;

const SYSTEMS = Array.from({ length: 60 }, (_, index) => ({
  id: `system-${index + 1}`,
  name: `System ${index + 1}`,
}));

const search = async ({ query, offset }: { query: string; offset: number }) => {
  await new Promise((resolve) => setTimeout(resolve, 150));
  const matches = SYSTEMS.filter((system) =>
    system.name.toLowerCase().includes(query.toLowerCase()),
  );
  return { items: matches.slice(offset, offset + 20), hasMore: matches.length > offset + 20 };
};

const resolveSelected = async (ids: string[]) =>
  ids.map((id) => {
    const found = SYSTEMS.find((system) => system.id === id);
    return { id, name: found?.name ?? null, accessible: Boolean(found) };
  });

const Demo = ({ multiple, initial }: { multiple?: boolean; initial?: string | string[] }) => {
  const [value, setValue] = useState<string | string[] | null>(initial ?? null);
  return (
    <div className="max-w-md space-y-2">
      <Label htmlFor="system">{multiple ? "Systems" : "System"}</Label>
      <ResourcePicker
        id="system"
        noun="system"
        {...(multiple
          ? { mode: "multiple" as const, value: Array.isArray(value) ? value : [], onValueChange: setValue }
          : { value: Array.isArray(value) ? null : value, onValueChange: setValue })}
        search={search}
        resolveSelected={resolveSelected}
      />
      <pre className="text-xs text-muted-foreground">{JSON.stringify(value ?? null)}</pre>
    </div>
  );
};

export const Single: Story = {
  render: () => <Demo />,
  play: pressToOpen({ name: "System", role: "combobox" }),
};

export const Multiple: Story = {
  render: () => <Demo multiple initial={["system-1", "system-2"]} />,
};

/** A selected system the person can no longer access stays visible. */
export const NoLongerAccessible: Story = {
  render: () => <Demo multiple initial={["system-3", "system-deleted"]} />,
};
