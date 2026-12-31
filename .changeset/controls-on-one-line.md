---
"@checkstack/ui": minor
"@checkstack/api-docs-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/script-packages-frontend": patch
"@checkstack/voice-frontend": patch
---

Button groups sit on the same line as the search box, dropdowns and switches beside them, in every filter row. The view switch of a list has the same height as the other controls of its row, and the endpoint filters of the API reference use the shared filter bar.

The button beside the package fields, the chat account field and the call flow steps is on their line too. A filter with a deselectable choice, such as the health filter on Home, wraps on a narrow phone instead of being cut off. `FormRowAction` puts a button on the line of the fields before it.
