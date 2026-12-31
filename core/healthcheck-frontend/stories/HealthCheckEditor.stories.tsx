import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import {
  INHERITABLE_ASSIGNMENT_FIELDS,
  type HealthCheckStrategyDto,
} from "@checkstack/healthcheck-common";
import { TypeChips } from "../src/components/editor/TypeChips";
import { typeChoices } from "../src/components/editor/type-choices.logic";
import { EditorSaveBar, EditorSection, EditorSectionIndex } from "@checkstack/ui";
import {
  EDITOR_SECTIONS,
  SECTION_TITLES,
  sectionAnchor,
  type EditorSectionId,
} from "../src/components/editor/editor-sections.logic";
import { SystemsTable } from "../src/components/assignments/SystemsTable";
import type { AssignmentRow, SystemRowView } from "../src/components/assignments/staged-systems.logic";

/**
 * The page-level parts of the one-page health check editor
 * (`/health-checks/new`, `/health-checks/:configId`): the type chips of
 * "What to check", a collapsible section with the section index, the
 * "Where it runs" systems table and the sticky save bar, all on the shared
 * editor kit of `@checkstack/ui` (see its "EditorPage" stories) with the
 * health check's own sections, anchors (`hc-section-<id>`) and labels.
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
    categoryLabel: "Networking",
    connectionIsTheCheck: false,
    example: "a web address",
    categoryOrder: 0,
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
    categoryLabel: "Networking",
    connectionIsTheCheck: false,
    example: "a web address",
    categoryOrder: 0,
    configSchema: { type: "object", properties: {} },
    templates: [{ id: "port", label: "Port", icon: "Plug", featured: 1, collectors: [] }],
  },
  {
    id: "healthcheck-dns",
    displayName: "DNS",
    description: "Resolve a name and check the records.",
    category: "networking",
    categoryLabel: "Networking",
    connectionIsTheCheck: false,
    example: "a web address",
    categoryOrder: 0,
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
      <EditorSectionIndex
        sections={EDITOR_SECTIONS.map((id) => ({ id, title: SECTION_TITLES[id], anchor: sectionAnchor(id) }))}
        issues={{ what: 0, rules: 1, where: 0, alerting: 0, more: 0 }}
        onJump={(anchor) => {
          const section = EDITOR_SECTIONS.find((id) => sectionAnchor(id) === anchor);
          if (section) setExpanded((current) => [...current, section]);
        }}
      />
      <div className="min-w-0 flex-1 space-y-4">
        <EditorSection
          anchor={sectionAnchor("what")}
          title={SECTION_TITLES.what}
          collapsible
          expanded={expanded.includes("what")}
          onExpandedChange={toggle("what")}
          issueCount={0}
          summary="HTTP: api.example.com, 1 check item"
        >
          <p className="text-sm">The type, its settings and the check items.</p>
        </EditorSection>
        <EditorSection
          anchor={sectionAnchor("rules")}
          title={SECTION_TITLES.rules}
          collapsible
          expanded={expanded.includes("rules")}
          onExpandedChange={toggle("rules")}
          issueCount={1}
          summary="2 rules"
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
      environments={["production", "staging"].map((id) => ({
        id,
        name: id,
        systemIds: rows.map(({ row }) => row.systemId),
      }))}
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
    <EditorSaveBar
      mode="create"
      createLabel="Create health check"
      summary={["HTTP check on api.example.com every minute", "Runs on Payments API"]}
      issues={[
        { section: "what", anchor: "hc-name-name", message: "Enter a name." },
        { section: "rules", anchor: "hc-rules-1", message: "Fix the rules of HTTP request." },
      ]}
      dirty
      pending={false}
      onSave={() => {}}
      onDiscard={() => {}}
      onJump={() => {}}
    />
  ),
};

export const SaveFooterWithoutSystem: Story = {
  name: "Save footer of a check without a system",
  render: () => (
    <EditorSaveBar
      mode="create"
      createLabel="Create health check"
      summary={["HTTP check on api.example.com every minute"]}
      warning="Choose a system, or it will not run yet."
      warningAnchor="hc-systems"
      issues={[]}
      dirty
      pending={false}
      onSave={() => {}}
      onDiscard={() => {}}
      onJump={() => {}}
    />
  ),
};

export const SaveFooterPartFailed: Story = {
  name: "Save footer after a failed part",
  render: () => (
    <EditorSaveBar
      mode="edit"
      summary={["HTTP check on api.example.com every minute"]}
      detail="Last test passed."
      issues={[]}
      dirty
      pending={false}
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
