import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { SegmentedControl } from "../src/components/SegmentedControl";
import { SettingsSection } from "../src/components/SettingsPageLayout";

const meta: Meta<typeof SegmentedControl> = {
  title: "Components/Inputs/SegmentedControl",
  component: SegmentedControl,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof SegmentedControl>;

type Scope = "starred" | "teams" | "all";

const ScopeSwitch = () => {
  const [scope, setScope] = useState<Scope>("teams");
  return (
    <div className="flex items-center gap-3">
      <SegmentedControl<Scope>
        ariaLabel="Scope"
        value={scope}
        onValueChange={setScope}
        options={[
          { value: "starred", label: "Starred" },
          { value: "teams", label: "My teams" },
          { value: "all", label: "All" },
        ]}
      />
      <span className="text-sm text-muted-foreground">Showing: {scope}</span>
    </div>
  );
};

/** Home's scope switch: three choices, one selected. */
export const Scope: Story = {
  render: () => <ScopeSwitch />,
};

type View = "triage" | "dashboard";

const ViewSwitch = () => {
  const [view, setView] = useState<View>("triage");
  return (
    <SegmentedControl<View>
      ariaLabel="Home view"
      size="sm"
      value={view}
      onValueChange={setView}
      options={[
        { value: "triage", label: "Triage" },
        { value: "dashboard", label: "Dashboard" },
      ]}
    />
  );
};

/** Small size, two options (Home's Triage / Dashboard view switch). */
export const Small: Story = {
  render: () => <ViewSwitch />,
};

/** A disabled option keeps its place and explains itself via `title`. */
export const WithDisabledOption: Story = {
  render: () => (
    <SegmentedControl<Scope>
      ariaLabel="Scope"
      value="all"
      onValueChange={() => {
        /* static */
      }}
      options={[
        {
          value: "starred",
          label: "Starred",
          disabled: true,
          title: "Not available on this instance",
        },
        { value: "teams", label: "My teams" },
        { value: "all", label: "All" },
      ]}
    />
  ),
};

type LinkTab = "claims" | "suggestions" | "ignored";

const HeaderSwitch = () => {
  const [tab, setTab] = useState<LinkTab>("claims");
  return (
    <div className="max-w-3xl">
      <SettingsSection
        id="links"
        title="Links"
        description="Component-to-system links, scoped to the systems you can read. Suggestions are never applied automatically."
        actions={
          <SegmentedControl<LinkTab>
            ariaLabel="Link category"
            size="sm"
            value={tab}
            onValueChange={setTab}
            options={[
              { value: "claims", label: "Claimed by annotation" },
              { value: "suggestions", label: "Suggested" },
              { value: "ignored", label: "Rejected" },
            ]}
          />
        }
      >
        <p className="text-sm text-muted-foreground">Showing: {tab}</p>
      </SettingsSection>
    </div>
  );
};

/**
 * In a section header's actions slot. Switching options never moves the
 * control: every segment keeps the same weight, padding and border in both
 * states (selection is the ink fill alone), so the group's width is fixed, and
 * the header's title block has a fixed flex basis so the wrap point depends
 * only on the card width.
 */
export const InSectionHeader: Story = {
  render: () => <HeaderSwitch />,
};

type Agent = "claude-code" | "opencode" | "codex" | "vscode" | "claude-app";

const NarrowSwitch = () => {
  const [agent, setAgent] = useState<Agent>("claude-code");
  return (
    <div className="w-[280px] rounded border border-border bg-card p-3">
      <SegmentedControl<Agent>
        ariaLabel="Agent"
        value={agent}
        onValueChange={setAgent}
        options={[
          { value: "claude-code", label: "Claude Code" },
          { value: "opencode", label: "opencode" },
          { value: "codex", label: "Codex" },
          { value: "vscode", label: "VS Code" },
          { value: "claude-app", label: "Claude app" },
        ]}
      />
    </div>
  );
};

/**
 * A narrow container (280px, a phone-width card). The segments do not fit, so
 * the control never overflows: it renders the same choice as a dropdown with
 * the same options and accessible name, and returns to segments once the
 * container is wide enough again.
 */
export const NarrowContainer: Story = {
  render: () => <NarrowSwitch />,
};

/**
 * A grid or column parent used to stretch the group into a full-width empty
 * strip. It keeps its natural width and sits at the start of the cell.
 */
export const InGridParent: Story = {
  render: () => (
    <div className="grid max-w-2xl gap-3 rounded border border-border bg-card p-4">
      <ScopeSwitch />
      <SegmentedControl<Scope>
        ariaLabel="Kind"
        value="all"
        onValueChange={() => {}}
        options={[
          { value: "starred", label: "Schedule" },
          { value: "teams", label: "Person" },
          { value: "all", label: "Team" },
        ]}
      />
    </div>
  ),
};

type Severity = "ok" | "warn" | "down";

const SeverityFilter = () => {
  const [value, setValue] = useState<Severity | null>("down");
  return (
    <SegmentedControl<Severity>
      ariaLabel="Status filter"
      mode="optional"
      value={value}
      onValueChange={setValue}
      options={[
        { value: "ok", label: "Healthy", count: 41 },
        { value: "warn", label: "Degraded", count: 3 },
        { value: "down", label: "Down", count: 0 },
      ]}
    />
  );
};

/** `mode="optional"` + `count`: clicking the selected segment clears the filter. */
export const DeselectableWithCounts: Story = { render: () => <SeverityFilter /> };

type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

const Weekdays = () => {
  const [days, setDays] = useState<Weekday[]>(["mon", "tue", "wed", "thu", "fri"]);
  return (
    <SegmentedControl<Weekday>
      ariaLabel="Days of the week"
      mode="multiple"
      wrap
      size="sm"
      value={days}
      onValueChange={setDays}
      options={[
        { value: "mon", label: "Mon" },
        { value: "tue", label: "Tue" },
        { value: "wed", label: "Wed" },
        { value: "thu", label: "Thu" },
        { value: "fri", label: "Fri" },
        { value: "sat", label: "Sat" },
        { value: "sun", label: "Sun" },
      ]}
    />
  );
};

/** `multiple` + `wrap`: a toggle set (weekdays, severity bands). */
export const MultipleWrapped: Story = { render: () => <Weekdays /> };

const Described = () => {
  const [value, setValue] = useState("down");
  return (
    <SegmentedControl
      ariaLabel="Fleet health filter"
      value={value}
      onValueChange={setValue}
      options={[
        { value: "all", label: "All", ariaLabel: "Show all systems" },
        { value: "down", label: "Down 1", ariaLabel: "Show only down systems" },
      ]}
    />
  );
};

/** A short visual label with a descriptive accessible name per option. */
export const DescriptiveNames: Story = { render: () => <Described /> };
