---
"@checkstack/script-packages-frontend": patch
"@checkstack/ui": minor
---

The "Script safety" page keeps your unsaved changes when you switch to another window and back.

For plugin authors: `@checkstack/ui` exports `followLoaded`, which updates a form after its stored value changed and keeps the edited fields.
