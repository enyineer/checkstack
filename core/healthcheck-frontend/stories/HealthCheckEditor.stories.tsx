import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import {
  INHERITABLE_ASSIGNMENT_FIELDS,
  type HealthCheckStrategyDto,
} from "@checkstack/healthcheck-common";
import { TypeChips } from "../src/components/editor/TypeChips";
import { typeChoices } from "../src/components/editor/type-choices.logic";
import { EditorSection, SectionIndex } from "../src/components/editor/EditorSection";
import { SaveFooter } from "../src/components/editor/SaveFooter";
import {
  EDITOR_SECTIONS,
  type EditorSectionId,
} from "../src/components/editor/editor-sections.logic";
import { SystemsTable } from "../src/components/assignments/SystemsTable";
import type { AssignmentRow, SystemRowView } from "../src/components/assignments/staged-systems.logic";

/**
 * The page-level parts of the one-page health check editor
 * (`/health-checks/new`, `/health-checks/:configId`): the type chips of
 * "What to check", a collapsible section with the section index, the
 * "Where it runs" systems table and the sticky save footer.
 */
const meta: Meta = {
  title: "Health checks/Editor",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

const strategies: HealthCheckStrategyDto[] = [
  {
    id: "healthcheck-http",
    displayName: "HTTP",
    category: "networking",
    configSchema: { type: "object", properties: {} },
    templates: [
      {
        id: "website",
        label: "Website or API",
        icon: "Globe",
        featured: 0,
        description: "Request a URL and check the response.",
        collectors: [{ collectorId: "healthcheck-http.request" }],
      },
    ],
  },
  {
    id: "healthcheck-tcp",
    displayName: "TCP",
    category: "networking",
    configSchema: { type: "object", properties: {} },
    templates: [{ id: "port", label: "Port", icon: "Plug", featured: 1, collectors: [] }],
  },
  {
    id: "healthcheck-dns",
    displayName: "DNS",
    description: "Resolve a name and check the records.",
    category: "networking",
    configSchema: { type: "object", properties: {} },
  },
];

function TypeChipsDemo() {
  const choices = typeChoices({ strategies });
  const [selected, setSelected] = useState<string>();
  return <TypeChips choices={choices} selectedKey={selected} onPick={(choice) => setSelected(choice.key)} />;
}

export const TypeChipsStory: Story = {
  name: "Type chips",
  render: () => <TypeChipsDemo />,
};

function SectionsDemo() {
  const [expanded, setExpanded] = useState<EditorSectionId[]>(["what"]);
  const toggle = (section: EditorSectionId) => (open: boolean) =>
    setExpanded((current) => (open ? [...current, section] : current.filter((id) => id !== section)));
  return (
    <div className="flex gap-6">
      <SectionIndex
        visible={[...EDITOR_SECTIONS]}
        issues={{ what: 0, rules: 1, where: 0, alerting: 0, more: 0 }}
        onJump={(section) => setExpanded((current) => [...current, section])}
      />
      <div className="min-w-0 flex-1 space-y-4">
        <EditorSection
          id="what"
          expanded={expanded.includes("what")}
          onExpandedChange={toggle("what")}
          issueCount={0}
          summary="HTTP: api.example.com, 1 check item"
        >
          <p className="text-sm">The type, its settings and the check items.</p>
        </EditorSection>
        <EditorSection
          id="rules"
          expanded={expanded.includes("rules")}
          onExpandedChange={toggle("rules")}
          issueCount={1}
          summary="2 rules across 1 check item"
        >
          <p className="text-sm">One rule editor per check item.</p>
        </EditorSection>
      </div>
    </div>
  );
}

export const Sections: Story = {
  render: () => <SectionsDemo />,
};

const baseRow: AssignmentRow = {
  systemId: "s1",
  systemName: "Payments API",
  enabled: true,
  stateThresholds: null,
  recoverySeconds: null,
  includeLocal: true,
  satelliteIds: [],
  satelliteEnvironmentIds: {},
  environmentIds: null,
  notificationPolicy: null,
  retentionConfig: null,
  inherited: [...INHERITABLE_ASSIGNMENT_FIELDS],
};

const rows: SystemRowView[] = [
  { row: baseRow, raw: baseRow, isNew: false, unsaved: false, overrides: [] },
  (() => {
    const row: AssignmentRow = {
      ...baseRow,
      systemId: "s2",
      systemName: "Checkout",
      satelliteIds: ["sat-eu"],
      inherited: INHERITABLE_ASSIGNMENT_FIELDS.filter((field) => field !== "locations"),
    };
    return { row, raw: row, isNew: true, unsaved: true, overrides: ["locations" as const] };
  })(),
  (() => {
    const row: AssignmentRow = { ...baseRow, systemId: "s3", systemName: "Billing (managed in Git)" };
    return { row, raw: row, isNew: false, unsaved: false, overrides: [] };
  })(),
];

export const SystemsTableStory: Story = {
  name: "Systems table",
  render: () => (
    <SystemsTable
      rows={rows}
      environmentName={(id) => id}
      systemEnvironmentIds={() => ["production", "staging"]}
      satelliteName={(id) => (id === "sat-eu" ? "EU West" : id)}
      readOnlyReason={(systemId) =>
        systemId === "s3" ? "This system is managed in Git, so its settings are read-only here." : undefined
      }
      onOpen={() => {}}
      onChange={() => {}}
      onRemove={() => {}}
    />
  ),
};

export const SaveFooterWithBlockers: Story = {
  name: "Save footer with blockers",
  render: () => (
    <SaveFooter
      mode="create"
      summary={["HTTP check on api.example.com every minute", "Runs on Payments API"]}
      issues={[
        { section: "what", anchor: "hc-name-name", message: "Enter a name" },
        { section: "rules", anchor: "hc-rules-1", message: "Fix the rules of HTTP request" },
      ]}
      systemCount={1}
      dirty
      saving={false}
      results={[]}
      onSave={() => {}}
      onDiscard={() => {}}
      onJump={() => {}}
    />
  ),
};

export const SaveFooterPartFailed: Story = {
  name: "Save footer after a failed part",
  render: () => (
    <SaveFooter
      mode="edit"
      summary={["HTTP check on api.example.com every minute"]}
      verdictLine="Last test passed."
      issues={[]}
      systemCount={2}
      dirty
      saving={false}
      results={[
        { key: "config", label: "Check", ok: true },
        { key: "system:s2", label: "Checkout", ok: false, message: "You cannot change this system's settings." },
      ]}
      onSave={() => {}}
      onDiscard={() => {}}
      onJump={() => {}}
    />
  ),
};
