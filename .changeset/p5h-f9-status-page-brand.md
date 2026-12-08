---
"@checkstack/status-page-frontend": minor
"@checkstack/status-page-common": patch
---

A status page's brand colour is now its link colour. The public page maps `theme.brandColorHsl` to `--link` and `--ring` (links, focus ring, the subscribe radios) instead of `--primary`, so the brand never repaints the ink button or any status colour. Public links use the link colour so the brand shows. The builder field is renamed "Link colour (HSL)" with a hint, and the `brandColorHsl` schema field and `updateStatusPage` AI description say brand colour = link colour. The stored field is unchanged.
