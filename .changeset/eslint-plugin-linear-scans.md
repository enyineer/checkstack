---
"@checkstack/eslint-plugin": patch
---

The Porcelain visual rules scan class names and inline styles in linear time. Two patterns could backtrack polynomially on crafted input (repeated `:data-[` variants, repeated colour property names); they now split the input and test each part with an anchored pattern, with the same results.
