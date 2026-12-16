import React from "react";
import type { Meta, StoryObj } from "@storybook/react";
import {
  EditorBody,
  EditorSaveBar,
  EditorSection,
  EditorSectionIndex,
  useEditorSections,
  useSaveShortcut,
  type EditorIssue,
} from "../src/components/EditorPage";
import { Input } from "../src/components/Input";
import { Label } from "../src/components/Label";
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
    : [{ section: "basics", anchor: "demo-title", message: "Enter a title" }];
  const editor = useEditorSections<SectionId>({
    prefix: "demo",
    sections: SECTIONS,
    issues,
    initialExpanded: ["basics", "schedule"],
  });
  const save = () => {
    if (issues.length > 0) editor.jumpTo(issues[0]!.anchor);
    else setSaved(true);
  };
  useSaveShortcut({ onSave: save });
  return (
    <div className="bg-background p-6">
      <EditorBody index={editor.indexProps}>
        <EditorSection {...editor.sectionProps("basics")} summary={title || "Untitled"}>
          <div className="space-y-2">
            <Label htmlFor="demo-title">Title</Label>
            <Input id="demo-title" value={title} onChange={(event) => setTitle(event.target.value)} />
          </div>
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
          saving={false}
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

/** The section sidebar on its own (EditorBody draws it from 1440px wide). */
export const SectionIndex: Story = {
  render: () => (
    <div className="min-w-[1440px] bg-background p-6">
      <EditorSectionIndex
        sections={[
          { id: "what", title: "What happened", anchor: "demo-section-what" },
          { id: "systems", title: "Affected systems", anchor: "demo-section-systems" },
          { id: "notify", title: "Notifications", anchor: "demo-section-notify" },
        ]}
        issues={{ what: 1, systems: 1 }}
        active="what"
        onJump={() => {}}
      />
    </div>
  ),
};
