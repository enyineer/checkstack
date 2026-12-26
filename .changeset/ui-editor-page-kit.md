---
"@checkstack/ui": minor
"@checkstack/ai-backend": patch
---

Add the `EditorPage` kit to `@checkstack/ui`: `EditorSection`, `EditorSectionIndex`, `EditorBody`, `EditorSaveBar`, `useEditorSections`, `useSaveShortcut` and their pure rules (`editorSaveState`, `issueCountsBySection`, `editorSectionAnchor`). Rich create and edit forms use it to become full-page editors with sections, a section index and one sticky Save, like the health-check editor. The docs index now includes the new "Editor pages" developer guide.

`EditorBody` draws the section index itself and its `index` prop (the `indexProps` of `useEditorSections`) is required, so every full-page editor shows the same section sidebar.
