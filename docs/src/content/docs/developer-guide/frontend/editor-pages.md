---
title: "Editor pages"
description: "Build create and edit forms as full-page editors with the EditorPage kit from @checkstack/ui: sections, a section index and one sticky Save."
---

A rich create or edit form is a full page with its own route, not a dialog. The `EditorPage` kit in `@checkstack/ui` gives every such editor the same shape as the health-check editor: fields grouped into section cards, a sticky index that jumps between them on wide screens, and one sticky save bar that lists what blocks the save.

## When to use a page, when a dialog

Use an editor page when the form has more than a handful of fields, long text (markdown), pickers that load lists, or a schedule. Examples: maintenance windows, incidents, SLOs, systems, environments, roles, telemetry sources, GitOps providers and integration connections.

Keep a [dialog](/checkstack/developer-guide/frontend/dialogs/) for a quick form of one to three fields that belongs to the page you are on, such as a new group, a secret value, or a status update on an incident.

## Routes

Give the editor a create route and an edit route in your plugin's `*-common` routes, and register both with a lazy `load` in the frontend plugin. Every button that used to open the dialog navigates instead, with `resolveRoute`. Pass any prefill (a preselected system) as search params.

```ts
// *-common/src/routes.ts
export const fooRoutes = createRoutes({
  plugin: pluginMetadata,
  routes: {
    list: { path: "/", ia: { parent: IaNodes.incidents, label: "Foos", icon: "Boxes" } },
    create: { path: "/new", ia: { parentRoute: "list", label: "New foo" } },
    edit: { path: "/:fooId/edit", ia: { parentRoute: "list", label: "Edit foo" } },
  },
});
```

## The kit

| Export | What it does |
| --- | --- |
| `useEditorSections({ prefix, sections, issues, initialExpanded? })` | Expanded state, the section being read, blocker counts per section and `jumpTo(anchor)`, which expands the section that holds the anchor and scrolls to it. |
| `EditorBody` | The page body: the section index beside the editor column. `index` (the `indexProps` of `useEditorSections`) is required; the index shows from three sections, so a short editor, such as a one-section settings editor, gets the full width. |
| `EditorSection` | One opaque section card. Collapsible, with a one-line `summary` when collapsed. Collapsed content stays mounted. |
| `EditorSectionIndex` | The sticky index of sections with blocker counts, drawn by `EditorBody`. Shown from 1440px. It is a navigation column (`data-nav-column="editor-section-index"`): beside the sidebar it makes two, the most a page may show. |
| `EditorSectionJump` | The section index of a phone: one **Go to section** button with a menu, with the sections and blocker counts of `EditorSectionIndex`. Hidden from the `md` breakpoint. Put it above the first section of a long editor. |
| `EditorSaveBar` | The sticky bar: what the save does, the blockers as jump links after the first save attempt, Cancel, Discard and the one Save. A page whose draft goes live in a second step puts that button in `publish`. `warning` replaces the summary line for something that does not block saving; `warningAnchor` makes it a link to where it is solved. |
| `useSaveShortcut({ onSave, pending })` | Ctrl or Cmd + S saves. `pending` is the same value the save bar gets: a press while a save runs, or a held key, does not save twice. |
| `issueCountsBySection`, `editorSectionAnchor` | The pure rules behind the components. |

```tsx
import {
  EditorBody,
  EditorSaveBar,
  EditorSection,
  FormRow,
  PageLayout,
  useEditorSections,
  useSaveShortcut,
  type EditorIssue,
} from "@checkstack/ui";
import { requiredMessage } from "@checkstack/common";

const SECTIONS = [
  { id: "what", title: "What" },
  { id: "when", title: "When" },
] as const;

export function FooEditorPage() {
  const issues: EditorIssue<"what" | "when">[] = draft.title.trim()
    ? []
    : [{ section: "what", anchor: "foo-title", message: requiredMessage({ field: "title" }) }];
  const editor = useEditorSections({ prefix: "foo", sections: SECTIONS, issues });
  const save = () => {
    if (issues.length > 0) return editor.jumpTo(issues[0].anchor);
    createFoo.mutate(draft);
  };
  useSaveShortcut({ onSave: save, pending: createFoo.isPending });

  return (
    <PageLayout title="New foo" maxWidth="full">
      <EditorBody index={editor.indexProps}>
        <EditorSection {...editor.sectionProps("what")} summary={draft.title}>
          <FormRow label="Title" htmlFor="foo-title" required error={titleError}>
            <Input id="foo-title" value={draft.title} onChange={(event) => patchDraft({ title: event.target.value })} />
          </FormRow>
        </EditorSection>
        <EditorSection {...editor.sectionProps("when")} summary="Today, 1 hour">
          {/* ... the fields of the second section */}
        </EditorSection>
        <EditorSaveBar
          mode="create"
          createLabel="Create foo"
          issues={issues}
          dirty={dirty}
          pending={createFoo.isPending}
          onSave={save}
          onCancel={() => navigate(listHref)}
          onJump={editor.jumpTo}
        />
      </EditorBody>
    </PageLayout>
  );
}
```

## Connector setup pages

Notification channels, sign-in methods, secrets backends and team channels share one shape: pick a type, fill in the type's settings, test the connection, switch it on. `@checkstack/ui` ships that flow as pieces on top of the kit, so each setup page is the same page with different data.

| Piece | What it does |
| --- | --- |
| `splitSchemaSections({ schema })` | Cuts a type's config schema into its declared `x-sections` (from `defineForm`), in order. A schema without sections is one "Settings" section; fields without a known section lead in a "Settings" section; hidden-only and empty sections are dropped. `x-advanced` fields stay in their section's "More options". |
| `mergeSectionValue({ previous, next, keys })` | Takes one section form's change into the whole config, so two section forms never overwrite each other. |
| `useSchemaFormSections` / `SchemaFormSections` | The section defs and save-blocking issues of a schema (each issue carries the section that holds the field), and one `EditorSection` with a `DynamicForm` per section. |
| `ConnectorTypePicker` | The "choose a type" radiogroup of `OptionCard`s (icon, name, description, optional badge). With `fixed`, a compact read-only row; `onChangeClick` adds a "Change" button. |
| `ConnectionTestPanel` | The Test section body: idle hint, running, success, or failure with collapsible details. It names the duration from one second on. `resetKey` clears the result when the draft changes. |
| `useConnectorSetup` / `ConnectorSetupLayout` | The standard page: Type (create only), the schema's sections, your own, Test, Status (an enable switch). |

```tsx
import {
  ConnectorSetupLayout,
  applySchemaDefaults,
  useConnectorSetup,
} from "@checkstack/ui";

export function ChannelSetupPage() {
  const [typeId, setTypeId] = useState<string | null>(null);
  const [value, setValue] = useState<Record<string, unknown>>({});
  const [enabled, setEnabled] = useState(true);
  const schema = types.find((type) => type.id === typeId)?.configSchema;

  const setup = useConnectorSetup({
    prefix: "ch",
    mode: "create",
    schema,
    value,
    idPrefix: "ch-field",
    typeId: typeId ?? undefined,
    hasTest: true,
    hasStatus: true,
  });

  return (
    <ConnectorSetupLayout
      title="Add notification channel"
      setup={setup}
      type={{
        options: types.map((type) => ({ id: type.id, label: type.label, icon: type.icon })),
        value: typeId,
        onValueChange: (next) => {
          setTypeId(next);
          setValue(applySchemaDefaults({ schema: configSchemaOf(next), value: {} }).value);
        },
      }}
      form={{
        schema: schema!,
        value,
        onValueChange: setValue,
        // The schema's defaults are no edit: move the saved copy along too.
        onDefaultsFilled: setValue,
        idPrefix: "ch-field",
      }}
      test={{
        onTest: () => client.testChannel.mutate({ type: typeId!, config: value }),
        resetKey: JSON.stringify(value),
        disabled: setup.issues.length > 0,
        disabledReason: "Fix the settings above before testing.",
      }}
      status={{ label: "Send alerts through this channel", enabled, onEnabledChange: setEnabled }}
      saveBar={{ dirty: true, pending: false, createLabel: "Create channel", onSave: save }}
    />
  );
}
```

The layout is optional sugar. A page that needs extra sections lists them in `useConnectorSetup({ extraSections })` and renders them as `children` of the layout (they land after the schema's sections and before Test). A section that must come first (for example "Before you start" with setup steps) goes in `leadSections` and renders as the layout's `lead` prop, right after Type. A page with a different order composes `useConnectorSetup`, `EditorBody`, `SchemaFormSections` and the other pieces itself. Section ids `type`, `test` and `status` are reserved for the standard sections.

> [!NOTE]
> Field ids are `<idPrefix>-<key>`; pass the same `idPrefix` to `useConnectorSetup` and the form so a save-bar issue jumps to the right input, including nested fields and list entries.

## Opening a record changes nothing

A generated form fills the schema's defaults and constants into a record that lacks them. It never reports that through `onValueChange`, because nobody edited anything. It calls `onDefaultsFilled` with a function that fills a value, and you apply that function to the draft and to the saved copy. The page then stays unchanged, and nothing is written until a person saves. `useEditorForm` does both with `fillDefaults`:

```tsx
const editor = useEditorForm({ data: savedConfig, toForm: (config) => config, initial: {} });

<DynamicForm
  schema={schema}
  value={editor.form}
  onValueChange={editor.setForm}
  onDefaultsFilled={editor.fillDefaults}
/>;
```

A default that a person cleared stays cleared.

## What a failed save shows

Nothing is red before the first save attempt, except a field the person changed and left. After the attempt every empty or wrong field says what it needs, the bar lists the problems ("URL: enter a full URL") and the page goes to the first one. A `DynamicForm` inside `EditorBody` learns about the attempt from the save bar. Elsewhere pass `revealAllErrors` yourself, and use `onProblemsChange` to get the problems with the DOM id of each field.

The page keeps the focused control above the save bar: the bar publishes its height with `useShellBottomBar()` (see [the app shell](/checkstack/developer-guide/frontend/app-shell/)), and the shell keeps that much free when it scrolls.

## Rules

- Save is never disabled for a blocker. Pressing it jumps to the first blocker, so the user learns what to fix.
- Compute blockers in a pure function and unit-test it. Each blocker's `anchor` is the DOM id of the field that fixes it.
- Guard unsaved changes with `useUnsavedChangesGuard`; Cancel asks before it discards.
- An edit page that seeds its draft once from a query sets `gcTime: 0, keepOnError: true` on that query (see [query invalidation](/checkstack/developer-guide/frontend/query-invalidation/)).
- Gate the save with the contract, as any write surface: `useGatedMutation` or `useProcedureAccess`, and pass `allowed` together with `loading` to `PageLayout` (see [access gating](/checkstack/developer-guide/frontend/access-gating/)).
