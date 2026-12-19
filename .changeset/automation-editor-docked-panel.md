---
"@checkstack/automation-frontend": minor
---

Rework the automation editor layout in the style of Home Assistant.

- Clicking a trigger, condition or step opens its settings in a panel docked to the right of the automation (a bottom sheet on small screens) instead of an overlay. The automation stays visible and scrollable and the open row is highlighted. Drag the panel edge or use the arrow keys on it to resize; the width is remembered in this browser. Steps inside blocks open in the same panel with a breadcrumb and a Back button. Escape or the close button closes it and returns focus to the row. The panel follows its item, not its position: deleting or reordering other rows, or undo, never switches it to a different item, and it closes when undo removes the item.
- One Add dialog replaces the three pickers. It opens on the right tab for where you clicked (Triggers, Conditions, Actions, Building blocks), shows a preview of the highlighted item with an Add button, and works from the keyboard (type to search, arrows to move, Enter to add). Flow kinds such as choose, repeat and delay are listed under Building blocks, and a condition can be added inside actions as a condition step. A new item opens in the panel right away.
- Undo and redo for the whole draft: toolbar buttons and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl+Y, up to 75 steps, with a burst of typing in one field counted as one step. Switching between Visual and YAML is a step. Inside a text field or the YAML editor the field's own undo applies. Saving or loading starts a fresh history.
- The metadata card now sits above the automation so the panel can dock beside both.
