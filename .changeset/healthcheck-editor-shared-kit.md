---
"@checkstack/healthcheck-frontend": patch
---

The health-check editor uses the shared editor kit from `@checkstack/ui` (`EditorSection`, `EditorSectionIndex`, `EditorSaveBar`, `useActiveSection`, `useSaveShortcut`, `scrollToEditorAnchor`) instead of its own copies. Section anchors (`hc-section-<id>`), labels ("Save and start", "Save without running") and the Ctrl/Cmd+S and Ctrl/Cmd+Enter shortcuts are unchanged.
