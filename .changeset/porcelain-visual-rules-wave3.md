---
"@checkstack/eslint-plugin": minor
---

`checkstack/porcelain-visual-rules` now also flags: any string whose tokens look like Tailwind classes (not only variables named like class containers), large radii (`rounded-xl` and up), tinted primary fills (`bg-primary/10`; the solid ink `bg-primary` and `hover:bg-primary/90` stay allowed), uppercase or tracked-out eyebrows (`uppercase font-mono` code tokens without wide tracking stay allowed), emoji in JSX text and string literals, and hard-coded hex / rgb colours in plain strings. New option `allowHardcodedColors` for token-definition files. Not breaking relative to 0.x (the package is new in 1.0): plugins that run the rule with the recommended config may see new errors for these patterns.
