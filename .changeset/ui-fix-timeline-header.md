---
"@checkstack/oncall-frontend": patch
---

The schedule timeline's day header shares the grid's width with a trailing gutter, so the last day's label is no longer clipped; the timeline keeps a minimum width so labels do not collide (it scrolls sideways on a phone).
