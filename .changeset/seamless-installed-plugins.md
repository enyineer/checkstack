---
"@checkstack/backend": patch
---

A plugin installed on 0.x keeps its data when 1.0 brings a built-in plugin with the same id. Releases before 1.0 did not record which id an installed package has, so the built-in plugin took the tables of the installed one for its own, skipped its migrations and failed on every query. The id is now read from the package before any plugin loads.

Uninstalling such a plugin together with its data also removes the configs that were moved aside for it.
