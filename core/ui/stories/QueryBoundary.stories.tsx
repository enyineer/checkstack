import type { Meta, StoryObj } from "@storybook/react";
import { staticRead } from "@checkstack/frontend-api";
import { QueryBoundary } from "../src/components/QueryBoundary";

const meta: Meta<typeof QueryBoundary> = {
  title: "Components/Feedback/QueryBoundary",
  component: QueryBoundary,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof QueryBoundary<string[]>>;

const Body = ({ items }: { items: string[] }) => (
  <ul className="list-disc pl-5 text-sm">
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
);

export const Loading: Story = {
  render: () => (
    <QueryBoundary<string[]> query={staticRead({ state: "loading" })} resource="checks">
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

/** `kind` brings the loading frame of a page: `table`, `cards`, `detail`, `form`. */
export const LoadingTable: Story = {
  render: () => (
    <QueryBoundary<string[]>
      query={staticRead({ state: "loading" })}
      resource="checks"
      kind="table"
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

export const Failed: Story = {
  render: () => (
    <QueryBoundary<string[]>
      query={staticRead({
        state: "error",
        error: new Error("Network request failed (504)"),
      })}
      resource="checks"
      empty={{ description: "Never shown for a failed read." }}
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

export const Denied: Story = {
  render: () => (
    <QueryBoundary<string[]>
      query={staticRead({ state: "denied" })}
      resource="checks"
      denied={
        <p className="text-sm text-muted-foreground">
          You do not have access to these checks.
        </p>
      }
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

export const Empty: Story = {
  render: () => (
    <QueryBoundary<string[]>
      query={staticRead({ state: "ready", data: [] })}
      resource="checks"
      empty={{ description: "Create a check to start monitoring an endpoint." }}
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

export const EmptyFilteredToGrants: Story = {
  render: () => (
    <QueryBoundary<string[]>
      query={staticRead({ state: "ready", data: [], scope: "visible" })}
      resource="incidents"
      empty={{ description: "Your teams' systems have no open incidents." }}
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

export const WithData: Story = {
  render: () => (
    <QueryBoundary<string[]>
      query={staticRead({ state: "ready", data: ["API", "Database", "Queue"] })}
      resource="checks"
      empty={{}}
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

/** Asking again failed; the last data stays (a read with `keepOnError`). */
export const RefreshFailed: Story = {
  render: () => (
    <QueryBoundary<string[]>
      query={staticRead({ state: "ready", data: ["API"], refreshError: new Error("backend down") })}
      resource="checks"
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

/** The query waits for something, here for a choice. */
export const Idle: Story = {
  render: () => (
    <QueryBoundary<string[]>
      query={staticRead({ state: "idle" })}
      resource="runs"
      idle={<p className="text-sm text-muted-foreground">Select a run.</p>}
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

export const CombinedQueries: Story = {
  render: () => (
    <QueryBoundary<string[]>
      query={staticRead({ state: "ready", data: ["API"] })}
      queries={[staticRead({ state: "loading" })]}
      resource="checks"
      kind="cards"
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};

export const Missing: Story = {
  render: () => (
    <QueryBoundary<string[]>
      query={staticRead({ state: "ready", data: [] })}
      isMissing={(items) => items.length === 0}
      missing={<p className="text-sm">This record no longer exists.</p>}
    >
      {(items) => <Body items={items} />}
    </QueryBoundary>
  ),
};
