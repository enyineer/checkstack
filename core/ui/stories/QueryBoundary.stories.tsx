import type { Meta, StoryObj } from "@storybook/react";
import { QueryBoundary } from "../src/components/QueryBoundary";

const meta: Meta<typeof QueryBoundary> = {
  title: "Components/Feedback/QueryBoundary",
  component: QueryBoundary,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof QueryBoundary<string[]>>;

const settled = {
  isLoading: false,
  isError: false,
  error: undefined,
  refetch: () => {},
};

const Body = ({ items }: { items: string[] }) => (
  <ul className="list-disc pl-5 text-sm">
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
);

export const Loading: Story = {
  render: () => (
    <QueryBoundary<string[]>
      query={{ ...settled, data: undefined, isLoading: true }}
      resource="checks"
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

export const ErrorState: Story = {
  render: () => (
    <QueryBoundary<string[]>
      query={{
        ...settled,
        data: undefined,
        isError: true,
        error: new Error("Network request failed (504)"),
      }}
      resource="checks"
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

export const Empty: Story = {
  render: () => (
    <QueryBoundary
      query={{ ...settled, data: [] }}
      resource="checks"
      empty={{ description: "Create a check to start monitoring an endpoint." }}
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

export const WithData: Story = {
  render: () => (
    <QueryBoundary
      query={{ ...settled, data: ["API", "Database", "Queue"] }}
      resource="checks"
      empty={{}}
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

export const Disabled: Story = {
  render: () => (
    <QueryBoundary<string[]>
      query={{ ...settled, data: undefined, fetchStatus: "idle" }}
      resource="runs"
      idle={<p className="text-sm text-muted-foreground">Select a run.</p>}
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

export const CombinedQueries: Story = {
  render: () => (
    <QueryBoundary
      query={{ ...settled, data: ["API"] }}
      queries={[{ ...settled, data: undefined, isLoading: true }]}
      resource="checks"
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

export const Missing: Story = {
  render: () => (
    <QueryBoundary
      query={{ ...settled, data: [] }}
      isMissing={(items) => items.length === 0}
      missing={<p className="text-sm">This record no longer exists.</p>}
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};
