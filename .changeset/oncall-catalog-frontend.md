---
"@checkstack/catalog-frontend": minor
---

The system page rail's "Owner and on-call" section is now "Owner and contacts": contacts are listed in their stored order and a label is plain text. Who is on call comes from the oncall plugin's own "On call" rail section. The groups table gets an "On call" column (filled by the oncall plugin through the new `CatalogGroupRowSlot`).
