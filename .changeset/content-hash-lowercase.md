---
"@checkstack/common": patch
---

`isContentHashedFileName` recognises every shape of Vite's 8-character base64url hash, including an all-lowercase one (`IncidentEditorPage-gsnfmvkv.js`), which an earlier "needs a digit or a capital" rule rejected and intermittently failed the frontend build. The un-hashed `mf-manifest.json` is excluded by name.
