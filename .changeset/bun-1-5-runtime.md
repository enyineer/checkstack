---
"@checkstack/backend": patch
"@checkstack/satellite": patch
---

Checkstack runs on Bun 1.5.0. The server and satellite images now name the exact Bun version they were tested on, instead of picking up whatever version is newest when the image is built.
