---
"@checkstack/script-packages-frontend": patch
"@checkstack/ui": minor
---

The "Script safety" page keeps your unsaved changes when it loads its data again in the background, for example after a package security check or when the network is back.

For plugin authors: `@checkstack/ui` exports `followLoaded`, which updates a form after its stored value changed and keeps the edited fields.
