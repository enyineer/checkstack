---
"@checkstack/embed-common": minor
"@checkstack/backstage-backend": patch
---

`EntityLink` carries the link's readable source: `source` (for example "catalog-info.yaml in acme/payments") and, when the location is a URL, `sourceUrl`. The Backstage entity-link provider fills them from the stored link's location with `describeLinkSource`, so a host shows "Linked to Payments API by annotation in catalog-info.yaml in acme/payments" instead of a raw `url:` location. Both fields are optional and absent for a suggestion.
