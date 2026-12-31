import React from "react";
import type { Meta, StoryObj } from "@storybook/react";
import { userEvent, within } from "storybook/test";
import {
  EditorSectionIndex,
  EditorSectionJump,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  useEditorSections,
  useSaveShortcut,
  type EditorIssue,
} from "../src/components/EditorPage";
import { Button } from "../src/components/Button";
import { FormRow } from "../src/components/FormRow";
import { Input } from "../src/components/Input";
import { Textarea } from "../src/components/Textarea";

const meta: Meta<typeof EditorSection> = {
  title: "Components/Layout/EditorPage",
  component: EditorSection,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "The full-page editor kit: an editor is one scrolling page with one Save, not a dialog. `EditorSection` cards hold the fields (collapsible with a one-line summary), `EditorSectionIndex` jumps between them from 1440px, and the sticky `EditorSaveBar` lists what blocks the save with jump links. `useEditorSections` holds the expanded state, the scrollspy and `jumpTo`; `useSaveShortcut` wires Ctrl/Cmd+S. The health-check editor and the maintenance, incident, SLO, catalog and settings editors use it.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof EditorSection>;

type SectionId = "basics" | "schedule" | "notes";
const SECTIONS = [
  { id: "basics", title: "Basics" },
  { id: "schedule", title: "Schedule" },
  { id: "notes", title: "Notes" },
] as const satisfies ReadonlyArray<{ id: SectionId; title: string }>;

function DemoEditor({ mode }: { mode: "create" | "edit" }) {
  const [title, setTitle] = React.useState(mode === "edit" ? "Database upgrade" : "");
  const [notes, setNotes] = React.useState("");
  const [saved, setSaved] = React.useState(false);
  const issues: EditorIssue<SectionId>[] = title.trim()
    ? []
    : [{ section: "basics", anchor: "demo-title", message: "Enter a title." }];
  const editor = useEditorSections<SectionId>({
    prefix: "demo",
    sections: SECTIONS,
    issues,
    initialExpanded: ["basics", "schedule"],
  });
  const save = () => {
    setTried(true);
    if (issues.length > 0) editor.jumpTo(issues[0]!.anchor);
    else setSaved(true);
  };
  useSaveShortcut({ onSave: save, pending: false });
  const [tried, setTried] = React.useState(false);
  return (
    <div className="bg-background p-6">
      <EditorBody index={editor.indexProps}>
        <EditorSection {...editor.sectionProps("basics")} summary={title || "Untitled"}>
          <FormRow label="Title" htmlFor="demo-title" required error={tried ? issues[0]?.message : undefined}>
            <Input id="demo-title" value={title} onChange={(event) => setTitle(event.target.value)} />
          </FormRow>
        </EditorSection>
        <EditorSection {...editor.sectionProps("schedule")} summary="Today, 1 hour">
          <p className="text-sm text-muted-foreground">Start, end and duration fields go here.</p>
        </EditorSection>
        <EditorSection {...editor.sectionProps("notes")} summary={notes || "No notes"}>
          <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} />
        </EditorSection>
        <EditorSaveBar
          mode={mode}
          createLabel="Schedule maintenance"
          summary={[saved ? "Saved." : `Schedules "${title || "untitled"}" for 1 hour.`]}
          issues={issues}
          dirty={mode === "create" || title !== "Database upgrade" || notes !== ""}
          pending={false}
          onSave={save}
          onDiscard={() => {
            setTitle("Database upgrade");
            setNotes("");
          }}
          onCancel={() => setSaved(false)}
          onJump={editor.jumpTo}
        />
      </EditorBody>
    </div>
  );
}

export const Create: Story = {
  render: () => <DemoEditor mode="create" />,
};

export const Edit: Story = {
  render: () => <DemoEditor mode="edit" />,
};

/** The section index beside the editor. `EditorBody` draws it from 1440px wide. */
export const SectionIndex: Story = {
  globals: { viewport: { value: "wide" } },
  render: () => <DemoEditor mode="create" />,
};

/** After a failed save the bar names the first problem and leads to it. */
export const FailedSave: Story = {
  render: () => <DemoEditor mode="create" />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Schedule maintenance" }));
  },
};

/** A page whose draft goes live in a second step puts it into the `publish` slot. */
export const WithPublish: Story = {
  render: () => (
    <div className="bg-background p-6">
      <EditorSaveBar
        mode="edit"
        summary={["2 changes are not live yet."]}
        issues={[]}
        dirty
        pending={false}
        onSave={() => {}}
        onDiscard={() => {}}
        onCancel={() => {}}
        onJump={() => {}}
        publish={<Button variant="secondary">Publish</Button>}
      />
    </div>
  ),
};

/** The section index on its own, for an editor that lays out its columns itself. */
export const IndexAlone: Story = {
  globals: { viewport: { value: "wide" } },
  render: () => (
    <EditorSectionIndex
      sections={[
        { id: "what", title: "What", anchor: "index-what" },
        { id: "when", title: "When", anchor: "index-when" },
        { id: "systems", title: "Affected systems", anchor: "index-systems" },
      ]}
      issues={{ systems: 1 }}
      active="when"
      onJump={() => {}}
    />
  ),
};

/** A warning that does not block saving leads to where it is solved. */
export const WarningWithLink: Story = {
  render: () => (
    <div className="bg-background p-6">
      <div id="warning-systems" tabIndex={-1} />
      <EditorSaveBar
        mode="create"
        createLabel="Create health check"
        summary={["Checks https://example.com every minute."]}
        warning="Choose a system, or it will not run yet."
        warningAnchor="warning-systems"
        issues={[]}
        dirty
        pending={false}
        onSave={() => {}}
        onDiscard={() => {}}
        onCancel={() => {}}
        onJump={() => {}}
      />
    </div>
  ),
};

/** On a phone, where the index has no room, one button leads to every section. */
export const SectionJumpPhone: Story = {
  globals: { viewport: { value: "phone" } },
  render: () => (
    <div className="bg-background p-4">
      <EditorSectionJump
        sections={[
          { id: "what", title: "What", anchor: "jump-what" },
          { id: "when", title: "When", anchor: "jump-when" },
        ]}
        issues={{ when: 1 }}
        onJump={() => {}}
      />
    </div>
  ),
};

/** Cancel, Discard and Save share one row on a phone, under the summary. */
export const SaveBarPhone: Story = {
  globals: { viewport: { value: "phone" } },
  render: () => (
    <div className="w-full max-w-80">
      <EditorSaveBar
        mode="edit"
        summary={["Schedules \"Database upgrade\" for 1 hour."]}
        issues={[]}
        dirty
        pending={false}
        onSave={() => {}}
        onDiscard={() => {}}
        onCancel={() => {}}
        onJump={() => {}}
      />
    </div>
  ),
};
