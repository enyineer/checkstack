---
"@checkstack/ui": patch
---

Fix three layout problems in shared components:

- `Alert`: text placed directly inside it stays one block. Before, a sentence with a link or inline code broke into one narrow column per element.
- `CodeBlock`: a long line scrolls inside the block instead of widening the dialog around it.
- `SegmentedControl`: status glyphs keep their own size, so the icons in one control match.
