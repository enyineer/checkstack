---
"@checkstack/ui": patch
---

A list option's highlight is no longer moved by a `mouseenter` the author did not cause. A browser also delivers `mouseenter` for an option that merely comes to sit under a pointer that has not moved, which happens routinely: a popover opens under the cursor left on the button that opened it. The `#` mention picker, `ResourcePicker` and the secret-name combobox in `SecretEnvEditor` all honoured that event, so they silently highlighted a record nobody had pointed at - and the next `Enter` inserted that record instead of the first suggestion. All three now move the highlight on `mousemove`, which fires only for real pointer movement, so hover-to-highlight still works. `scripts/no-hover-highlight.test.ts` guards the pattern repo-wide.
