import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "../src/components/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardHeaderRow,
  CardTitle,
} from "../src/components/Card";

const meta: Meta<typeof Card> = {
  title: "Components/Display/Card",
  component: Card,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof Card>;

export const Basic: Story = {
  render: () => (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle>HTTP Health Check</CardTitle>
        <CardDescription>Probe a public endpoint every 60 seconds.</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">
          A card is the standard container for plugin panels.
        </p>
      </CardContent>
      <CardFooter className="justify-end gap-2">
        <Button variant="ghost">Cancel</Button>
        <Button>Save</Button>
      </CardFooter>
    </Card>
  ),
};

export const HeaderRow: Story = {
  name: "Header row (title with actions)",
  render: () => (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardHeaderRow>
          <CardTitle>Health checks</CardTitle>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm">
              Filter
            </Button>
            <Button size="sm">New check</Button>
          </div>
        </CardHeaderRow>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">
          CardHeaderRow stacks the title and its actions on narrow screens and
          lines them up in one row from the sm breakpoint.
        </p>
      </CardContent>
    </Card>
  ),
};
